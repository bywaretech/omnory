import { referenceWarnings } from './reference-warnings';
import { orderedTableRows } from '@omnory/domain';
import { richTableWarnings } from './rich-warnings';
import { contentToPlainText, hostOf, type RichMark, type RichNode } from '@omnory/domain';
import { smoothPath } from '@omnory/workspace';
import type { PDFDocument, PDFFont, PDFPage, RGB } from 'pdf-lib';
import type { ExportContext, ExportItem, ExportResult, ExportWarning } from './export-types';
import { checkAborted } from './order';

type FontKey = 'regular' | 'bold' | 'italic' | 'boldItalic' | 'mono';
interface Run {
  text: string;
  font: FontKey;
}
type ParaKind = 'h1' | 'h2' | 'h3' | 'p' | 'quote' | 'code' | 'li' | 'rule';
interface Para {
  kind: ParaKind;
  runs: Run[];
  indent: number;
  prefix?: string;
}

const PAGE = { w: 595.28, h: 841.89, margin: 56 };
const rgb = (red: number, green: number, blue: number) =>
  ({ type: 'RGB', red, green, blue }) as RGB;
const INK = rgb(0.13, 0.13, 0.14);
const MUTED = rgb(0.38, 0.4, 0.43);
const ACCENT = rgb(0.27, 0.35, 0.78);
const RULE = rgb(0.86, 0.87, 0.89);
const CODE_BG = rgb(0.96, 0.96, 0.95);

const TRANSLITERATE: Record<string, string> = {
  '⌘': 'Cmd',
  '⌥': 'Alt',
  '⇧': 'Shift',
  '⌃': 'Ctrl',
  '↵': 'Enter',
  '→': '->',
  '←': '<-',
  '↑': '^',
  '↓': 'v',
  '⇒': '=>',
  '≤': '<=',
  '≥': '>=',
  '≠': '!=',
  '✓': 'v',
  '✔': 'v',
  '✗': 'x',
  '☐': '[ ]',
  '☑': '[x]',
  '\u00a0': ' ',
  '\u2009': ' ',
  '\u200b': '',
};

const STYLE: Record<ParaKind, { size: number; leading: number; before: number; font: FontKey }> = {
  h1: { size: 20, leading: 1.25, before: 10, font: 'bold' },
  h2: { size: 16, leading: 1.3, before: 8, font: 'bold' },
  h3: { size: 13, leading: 1.3, before: 6, font: 'bold' },
  p: { size: 11, leading: 1.5, before: 4, font: 'regular' },
  quote: { size: 11, leading: 1.5, before: 4, font: 'italic' },
  code: { size: 9, leading: 1.45, before: 6, font: 'mono' },
  li: { size: 11, leading: 1.5, before: 2, font: 'regular' },
  rule: { size: 11, leading: 1, before: 8, font: 'regular' },
};

function fontFor(marks: readonly RichMark[] = []): FontKey {
  const bold = marks.some((m) => m.type === 'bold');
  const italic = marks.some((m) => m.type === 'italic');
  if (marks.some((m) => m.type === 'code')) return 'mono';
  if (bold && italic) return 'boldItalic';
  if (bold) return 'bold';
  return italic ? 'italic' : 'regular';
}

function runsOf(nodes: readonly RichNode[] = [], base?: FontKey): Run[] {
  const runs: Run[] = [];
  for (const node of nodes) {
    if (node.type === 'text')
      runs.push({
        text: node.text ?? '',
        font: base && !node.marks?.length ? base : fontFor(node.marks),
      });
    else if (node.type === 'hardBreak') runs.push({ text: '\n', font: 'regular' });
    else runs.push(...runsOf(node.content, base));
  }
  return runs;
}

type Flow = Para | { kind: 'table'; rows: string[][]; header: boolean };

function richToParas(nodes: readonly RichNode[] = [], indent = 0, quote = false): Flow[] {
  const out: Flow[] = [];
  for (const node of nodes) {
    switch (node.type) {
      case 'heading': {
        const level = Number(node.attrs?.['level'] ?? 1);
        const kind = level <= 1 ? 'h1' : level === 2 ? 'h2' : 'h3';
        out.push({ kind, runs: runsOf(node.content, 'bold'), indent });
        break;
      }
      case 'paragraph':
        out.push({ kind: quote ? 'quote' : 'p', runs: runsOf(node.content), indent });
        break;
      case 'blockquote':
        out.push(...richToParas(node.content, indent + 12, true));
        break;
      case 'codeBlock':
        out.push({
          kind: 'code',
          runs: [{ text: (node.content ?? []).map((c) => c.text ?? '').join(''), font: 'mono' }],
          indent,
        });
        break;
      case 'horizontalRule':
        out.push({ kind: 'rule', runs: [], indent });
        break;
      case 'bulletList':
      case 'orderedList':
      case 'taskList': {
        const start = Number(node.attrs?.['start'] ?? 1);
        (node.content ?? []).forEach((item, i) => {
          const prefix =
            node.type === 'orderedList'
              ? `${start + i}.`
              : node.type === 'taskList'
                ? item.attrs?.['checked']
                  ? '[x]'
                  : '[ ]'
                : '•';
          const children = richToParas(item.content, indent + 16, quote);
          const first = children[0];
          if (first && (first.kind === 'p' || first.kind === 'quote')) {
            children[0] = { ...first, kind: 'li', prefix };
          } else children.unshift({ kind: 'li', runs: [], indent: indent + 16, prefix });
          out.push(...children);
        });
        break;
      }
      case 'table':
        out.push({
          kind: 'table',
          rows: (node.content ?? []).map((row) =>
            (row.content ?? []).map((cell) => contentToPlainText({ kind: 'text', doc: cell })),
          ),
          header: (node.content?.[0]?.content ?? []).some((cell) => cell.type === 'tableHeader'),
        });
        break;
      default:
        if (node.content) out.push(...richToParas(node.content, indent, quote));
    }
  }
  return out;
}

class PdfWriter {
  page: PDFPage;
  y: number;
  replaced = 0;
  private readonly support = new Map<string, boolean>();

  constructor(
    private readonly doc: PDFDocument,
    readonly fonts: Record<FontKey, PDFFont>,
  ) {
    this.page = doc.addPage([PAGE.w, PAGE.h]);
    this.y = PAGE.h - PAGE.margin;
  }

  get width(): number {
    return PAGE.w - PAGE.margin * 2;
  }

  ensure(height: number): void {
    if (this.y - height < PAGE.margin) this.newPage();
  }

  newPage(): void {
    this.page = this.doc.addPage([PAGE.w, PAGE.h]);
    this.y = PAGE.h - PAGE.margin;
  }

  safe(text: string, font: FontKey): string {
    const f = this.fonts[font];
    let out = '';
    for (const char of text.replace(/\t/g, '    ')) {
      const key = `${font}:${char}`;
      let ok = this.support.get(key);
      if (ok === undefined) {
        try {
          f.encodeText(char);
          ok = true;
        } catch {
          ok = false;
        }
        this.support.set(key, ok);
      }
      if (ok) out += char;
      else if (TRANSLITERATE[char] !== undefined) out += TRANSLITERATE[char];
      else {
        out += '?';
        this.replaced++;
      }
    }
    return out;
  }

  measure(text: string, font: FontKey, size: number): number {
    return this.fonts[font].widthOfTextAtSize(text, size);
  }

  layout(runs: readonly Run[], width: number, size: number): Run[][] {
    const lines: Run[][] = [[]];
    let lineWidth = 0;
    const push = (run: Run, w: number) => {
      const line = lines.at(-1)!;
      const last = line.at(-1);
      if (last && last.font === run.font) last.text += run.text;
      else line.push({ ...run });
      lineWidth += w;
    };
    for (const run of runs) {
      const safeText = this.safe(run.text, run.font);
      for (const piece of safeText.split(/(\n| +)/)) {
        if (piece === '') continue;
        if (piece === '\n') {
          lines.push([]);
          lineWidth = 0;
          continue;
        }
        const w = this.measure(piece, run.font, size);
        if (/^ +$/.test(piece)) {
          if (lineWidth > 0) push({ text: piece, font: run.font }, w);
          continue;
        }
        if (lineWidth + w > width && lineWidth > 0) {
          const line = lines.at(-1)!;
          const tail = line.at(-1);
          if (tail) tail.text = tail.text.replace(/ +$/, '');
          lines.push([]);
          lineWidth = 0;
        }
        if (w > width) {
          let chunk = '';
          for (const char of piece) {
            const next = chunk + char;
            if (this.measure(next, run.font, size) > width - lineWidth && chunk) {
              push({ text: chunk, font: run.font }, this.measure(chunk, run.font, size));
              lines.push([]);
              lineWidth = 0;
              chunk = char;
            } else chunk = next;
          }
          if (chunk) push({ text: chunk, font: run.font }, this.measure(chunk, run.font, size));
        } else push({ text: piece, font: run.font }, w);
      }
    }
    return lines;
  }

  drawLines(
    lines: readonly Run[][],
    x: number,
    size: number,
    leading: number,
    color = INK,
    background?: typeof CODE_BG,
  ): void {
    const lineHeight = size * leading;
    for (const line of lines) {
      this.ensure(lineHeight);
      if (background) {
        this.page.drawRectangle({
          x: x - 6,
          y: this.y - lineHeight + size * 0.1,
          width: this.width - (x - PAGE.margin) + 6,
          height: lineHeight,
          color: background,
        });
      }
      let cursor = x;
      for (const run of line) {
        this.page.drawText(run.text, {
          x: cursor,
          y: this.y - size,
          size,
          font: this.fonts[run.font],
          color,
        });
        cursor += this.measure(run.text, run.font, size);
      }
      this.y -= lineHeight;
    }
  }

  paragraph(para: Para): void {
    const style = STYLE[para.kind];
    this.y -= style.before;
    if (para.kind === 'rule') {
      this.ensure(10);
      this.page.drawLine({
        start: { x: PAGE.margin, y: this.y - 4 },
        end: { x: PAGE.w - PAGE.margin, y: this.y - 4 },
        thickness: 0.6,
        color: RULE,
      });
      this.y -= 10;
      return;
    }
    const x = PAGE.margin + para.indent;
    const width = this.width - para.indent;
    if (para.kind === 'code') {
      const lines = para.runs[0]!.text.split('\n').flatMap((line) =>
        this.layout([{ text: line || ' ', font: 'mono' }], width - 6, style.size),
      );
      this.y -= 4;
      this.drawLines(lines, x + 6, style.size, style.leading, INK, CODE_BG);
      this.y -= 4;
      return;
    }
    const lines = this.layout(
      para.runs.length ? para.runs : [{ text: ' ', font: style.font }],
      width,
      style.size,
    );
    if (para.prefix) {
      this.ensure(style.size * style.leading);
      const prefix = this.safe(para.prefix, 'regular');
      this.page.drawText(prefix, {
        x: x - this.measure(prefix, 'regular', style.size) - 5,
        y: this.y - style.size,
        size: style.size,
        font: this.fonts.regular,
        color: MUTED,
      });
    }
    if (para.kind === 'quote') {
      const height = lines.length * style.size * style.leading;
      this.ensure(Math.min(height, style.size * style.leading));
      this.page.drawRectangle({
        x: x - 10,
        y: this.y - Math.min(height, this.y - PAGE.margin),
        width: 2,
        height: Math.min(height, this.y - PAGE.margin),
        color: RULE,
      });
    }
    this.drawLines(lines, x, style.size, style.leading, para.kind === 'quote' ? MUTED : INK);
  }

  label(text: string, size = 9, color = MUTED): void {
    this.drawLines(
      this.layout([{ text, font: 'regular' }], this.width, size),
      PAGE.margin,
      size,
      1.4,
      color,
    );
  }
}

async function renderItem(
  writer: PdfWriter,
  doc: PDFDocument,
  item: ExportItem,
  warnings: ExportWarning[],
): Promise<void> {
  const content = item.block.content;
  if (item.selectionText !== undefined) {
    for (const line of item.selectionText.split('\n'))
      writer.paragraph({ kind: 'p', runs: [{ text: line, font: 'regular' }], indent: 0 });
    return;
  }
  switch (content.kind) {
    case 'text':
      for (const para of richToParas(content.doc.content)) {
        if (para.kind === 'table') drawTable(writer, para.rows, para.header);
        else writer.paragraph(para);
      }
      return;
    case 'code':
      if (content.filename) writer.label(content.filename);
      writer.paragraph({ kind: 'code', runs: [{ text: content.source, font: 'mono' }], indent: 0 });
      return;
    case 'link':
      writer.paragraph({
        kind: 'p',
        runs: [{ text: content.title || hostOf(content.url), font: 'bold' }],
        indent: 0,
      });
      writer.label(content.url, 9, ACCENT);
      if (content.note)
        writer.paragraph({ kind: 'p', runs: [{ text: content.note, font: 'regular' }], indent: 0 });
      return;
    case 'checklist':
      if (content.title)
        writer.paragraph({ kind: 'h3', runs: [{ text: content.title, font: 'bold' }], indent: 0 });
      for (const entry of content.items) {
        writer.paragraph({
          kind: 'li',
          runs: [{ text: entry.text, font: 'regular' }],
          indent: 22,
          prefix: entry.done ? '[x]' : '[ ]',
        });
      }
      return;
    case 'table':
      drawTable(
        writer,
        orderedTableRows(content).map((r) => r.cells),
        content.header,
      );
      return;
    case 'file':
      writer.paragraph({ kind: 'p', runs: [{ text: content.name, font: 'bold' }], indent: 0 });
      writer.label(`${content.mime || 'application/octet-stream'} · ${formatBytes(content.size)}`);
      return;
    case 'image': {
      const raster = await item.asset?.loadRaster?.();
      if (!raster) {
        warnings.push({ code: 'imageOmitted', name: content.name });
        writer.label(`[${content.alt || content.name}]`);
        return;
      }
      const image =
        raster.mime === 'image/png'
          ? await doc.embedPng(raster.bytes)
          : await doc.embedJpg(raster.bytes);
      const maxH = PAGE.h * 0.55;
      const scale = Math.min(writer.width / raster.width, maxH / raster.height, 1);
      const w = raster.width * scale;
      const h = raster.height * scale;
      writer.y -= 6;
      writer.ensure(h);
      writer.page.drawImage(image, { x: PAGE.w / 2 - w / 2, y: writer.y - h, width: w, height: h });
      writer.y -= h + 4;
      if (content.alt) writer.label(content.alt);
      return;
    }
    case 'ink': {
      const p = item.placement;
      if (!p) return;
      const scale = Math.min(1, writer.width / p.w);
      const h = p.h * scale;
      writer.y -= 6;
      writer.ensure(h);
      for (const stroke of content.strokes) {
        const path = smoothPath(stroke.points);
        if (path) {
          writer.page.drawSvgPath(path, {
            x: PAGE.margin,
            y: writer.y,
            scale,
            borderColor: INK,
            borderWidth: stroke.width * scale,
          });
        }
      }
      writer.y -= h + 4;
      return;
    }
    case 'unknown':
      writer.paragraph({
        kind: 'code',
        runs: [{ text: content.raw.slice(0, 20_000), font: 'mono' }],
        indent: 0,
      });
      return;
  }
}

function drawTable(writer: PdfWriter, rows: readonly (readonly string[])[], header: boolean): void {
  const columns = Math.max(1, ...rows.map((r) => r.length));
  const colWidth = writer.width / columns;
  const size = 9;
  const lineHeight = size * 1.4;
  writer.y -= 4;
  rows.forEach((row, rowIndex) => {
    const font: FontKey = header && rowIndex === 0 ? 'bold' : 'regular';
    const cells = Array.from({ length: columns }, (_, i) =>
      writer.layout([{ text: row[i] ?? '', font }], colWidth - 8, size),
    );
    const height = Math.max(...cells.map((lines) => lines.length)) * lineHeight + 6;
    writer.ensure(height);
    cells.forEach((lines, col) => {
      const x = PAGE.margin + col * colWidth;
      writer.page.drawRectangle({
        x,
        y: writer.y - height,
        width: colWidth,
        height,
        borderColor: RULE,
        borderWidth: 0.5,
        color: header && rowIndex === 0 ? CODE_BG : undefined,
      });
      let y = writer.y - 3;
      for (const line of lines) {
        let cursor = x + 4;
        for (const run of line) {
          writer.page.drawText(run.text, {
            x: cursor,
            y: y - size,
            size,
            font: writer.fonts[run.font],
            color: INK,
          });
          cursor += writer.measure(run.text, run.font, size);
        }
        y -= lineHeight;
      }
    });
    writer.y -= height;
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`;
}

export async function exportPdf(context: ExportContext, title: string): Promise<ExportResult> {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setTitle(title || 'Omnory');
  doc.setCreator('Omnory');
  doc.setProducer('Omnory');
  doc.setCreationDate(new Date());
  const fonts: Record<FontKey, PDFFont> = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    italic: await doc.embedFont(StandardFonts.HelveticaOblique),
    boldItalic: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
    mono: await doc.embedFont(StandardFonts.Courier),
  };
  const writer = new PdfWriter(doc, fonts);
  const warnings: ExportWarning[] = [...richTableWarnings(context), ...referenceWarnings(context)];
  for (const [i, item] of context.items.entries()) {
    checkAborted(context.signal);
    if (i > 0) writer.y -= 18;
    await renderItem(writer, doc, item, warnings);
    context.onProgress?.((i + 1) / context.items.length);
  }
  const pages = doc.getPages();
  pages.forEach((page, i) => {
    const label = `${i + 1} / ${pages.length}`;
    page.drawText(label, {
      x: PAGE.w / 2 - fonts.regular.widthOfTextAtSize(label, 8) / 2,
      y: 28,
      size: 8,
      font: fonts.regular,
      color: MUTED,
    });
  });
  if (writer.replaced > 0) warnings.push({ code: 'unsupportedCharacters', count: writer.replaced });
  const data = await doc.save();
  return { data, mime: 'application/pdf', extension: 'pdf', warnings };
}
