import type { RichNode } from '@omnory/domain';
import { parseSafeUrl } from '@omnory/domain';
import { strFromU8, unzipSync } from 'fflate';

export interface DocxRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
  href?: string;
}

interface DocxImage {
  src: string;
  alt: string;
}

export type DocxBlock =
  | { kind: 'heading'; level: 1 | 2 | 3 | 4; runs: DocxRun[]; text: string }
  | { kind: 'paragraph'; runs: DocxRun[]; text: string; images?: DocxImage[] }
  | { kind: 'list-item'; ordered: boolean; level: number; runs: DocxRun[]; text: string }
  | { kind: 'table'; rows: string[][] };

export interface ParsedDocx {
  blocks: DocxBlock[];
  plainText: string;
  wordCount: number;
  paragraphCount: number;
  /** Object URLs created for embedded images; caller must revoke on unmount. */
  objectUrls: string[];
}

interface XmlEl {
  name: string;
  attrs: Record<string, string>;
  children: (XmlEl | string)[];
}

const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
};

function decodeXmlEntities(raw: string): string {
  return raw.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, code: string) => {
    if (code === 'amp') return '&';
    if (code === 'lt') return '<';
    if (code === 'gt') return '>';
    if (code === 'quot') return '"';
    if (code === 'apos') return "'";
    if (code.startsWith('#x')) {
      const cp = Number.parseInt(code.slice(2), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    if (code.startsWith('#')) {
      const cp = Number.parseInt(code.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    return m;
  });
}

function stripNs(name: string): string {
  const idx = name.indexOf(':');
  return idx === -1 ? name : name.slice(idx + 1);
}

/**
 * Pure-JS XML parser so DOCX reading works under strict Trusted Types CSP
 * without ever calling DOMParser.parseFromString.
 */
export function parseXml(source: string): XmlEl {
  const root: XmlEl = { name: '#root', attrs: {}, children: [] };
  const stack: XmlEl[] = [root];
  const len = source.length;
  let i = 0;

  while (i < len) {
    const lt = source.indexOf('<', i);
    if (lt === -1) {
      if (i < len) stack[stack.length - 1]!.children.push(decodeXmlEntities(source.slice(i)));
      break;
    }
    if (lt > i) {
      stack[stack.length - 1]!.children.push(decodeXmlEntities(source.slice(i, lt)));
    }
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4);
      i = end === -1 ? len : end + 3;
      continue;
    }
    if (source.startsWith('<![CDATA[', lt)) {
      const end = source.indexOf(']]>', lt + 9);
      const data = end === -1 ? source.slice(lt + 9) : source.slice(lt + 9, end);
      stack[stack.length - 1]!.children.push(data);
      i = end === -1 ? len : end + 3;
      continue;
    }
    if (source.startsWith('<?', lt)) {
      const end = source.indexOf('?>', lt + 2);
      i = end === -1 ? len : end + 2;
      continue;
    }
    if (source.startsWith('<!', lt)) {
      const end = source.indexOf('>', lt + 2);
      i = end === -1 ? len : end + 1;
      continue;
    }

    // Find closing '>' outside quotes
    let gt = lt + 1;
    let quote: string | null = null;
    while (gt < len) {
      const ch = source[gt]!;
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      gt++;
    }
    if (gt >= len) break;

    const rawTag = source.slice(lt + 1, gt).trim();
    i = gt + 1;

    if (!rawTag) continue;
    if (rawTag.startsWith('/')) {
      const closeName = stripNs(rawTag.slice(1).trim());
      for (let s = stack.length - 1; s >= 1; s--) {
        if (stack[s]!.name === closeName) {
          stack.length = s;
          break;
        }
      }
      continue;
    }

    const selfClosing = rawTag.endsWith('/');
    const body = selfClosing ? rawTag.slice(0, -1).trim() : rawTag;
    const spaceIdx = body.search(/[\s/]/);
    const fullName = spaceIdx === -1 ? body : body.slice(0, spaceIdx);
    const attrPart = spaceIdx === -1 ? '' : body.slice(spaceIdx);

    const attrs: Record<string, string> = {};
    const attrRe = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let m: RegExpExecArray | null;
    while ((m = attrRe.exec(attrPart)) !== null) {
      const k = stripNs(m[1]!);
      attrs[k] = decodeXmlEntities(m[2] ?? m[3] ?? '');
    }

    const el: XmlEl = { name: stripNs(fullName), attrs, children: [] };
    stack[stack.length - 1]!.children.push(el);
    if (!selfClosing) stack.push(el);
  }

  return root;
}

export function childElements(parent: XmlEl, name?: string): XmlEl[] {
  const out: XmlEl[] = [];
  for (const ch of parent.children) {
    if (typeof ch === 'string') continue;
    if (!name || ch.name === name) out.push(ch);
  }
  return out;
}

export function firstChild(parent: XmlEl, name: string): XmlEl | null {
  for (const ch of parent.children) {
    if (typeof ch !== 'string' && ch.name === name) return ch;
  }
  return null;
}

export function findDescendants(parent: XmlEl, name: string, out: XmlEl[] = []): XmlEl[] {
  for (const ch of parent.children) {
    if (typeof ch === 'string') continue;
    if (ch.name === name) out.push(ch);
    findDescendants(ch, name, out);
  }
  return out;
}

export function textOf(el: XmlEl): string {
  let out = '';
  for (const ch of el.children) {
    if (typeof ch === 'string') out += ch;
    else out += textOf(ch);
  }
  return out;
}

function isEnabledToggle(el: XmlEl | null): boolean {
  if (!el) return false;
  const val = el.attrs['val'];
  return val === undefined || (val !== '0' && val.toLowerCase() !== 'false' && val !== 'none');
}

export function extractRels(xml: string | null): Map<string, { target: string; type: string }> {
  const map = new Map<string, { target: string; type: string }>();
  if (!xml) return map;
  const tree = parseXml(xml);
  for (const el of findDescendants(tree, 'Relationship')) {
    const id = el.attrs['Id'];
    const target = el.attrs['Target'];
    const type = el.attrs['Type'] ?? '';
    if (id && target) map.set(id, { target, type });
  }
  return map;
}

function extractNumberingOrdered(xml: string | null): Set<string> {
  const ordered = new Set<string>();
  if (!xml) return ordered;
  const tree = parseXml(xml);
  const abstractOrdered = new Map<string, boolean>();
  for (const el of findDescendants(tree, 'abstractNum')) {
    const id = el.attrs['abstractNumId'];
    if (!id) continue;
    const lvl = firstChild(el, 'lvl');
    const fmt = lvl ? firstChild(lvl, 'numFmt')?.attrs['val'] : undefined;
    abstractOrdered.set(id, fmt !== undefined && fmt !== 'bullet' && fmt !== 'none');
  }
  for (const el of findDescendants(tree, 'num')) {
    const numId = el.attrs['numId'];
    const abstractRef = firstChild(el, 'abstractNumId')?.attrs['val'];
    if (numId && abstractRef && abstractOrdered.get(abstractRef)) ordered.add(numId);
  }
  return ordered;
}

function parseRunElement(runEl: XmlEl, href?: string): { runs: DocxRun[]; embedIds: string[] } {
  const runs: DocxRun[] = [];
  const embedIds: string[] = [];
  const rPr = firstChild(runEl, 'rPr');
  const bold = rPr ? isEnabledToggle(firstChild(rPr, 'b')) : false;
  const italic = rPr ? isEnabledToggle(firstChild(rPr, 'i')) : false;
  const underline = rPr ? isEnabledToggle(firstChild(rPr, 'u')) : false;
  const strike = rPr ? isEnabledToggle(firstChild(rPr, 'strike')) : false;
  const rFonts = rPr ? firstChild(rPr, 'rFonts') : null;
  const fontName = (rFonts?.attrs['ascii'] ?? rFonts?.attrs['hAnsi'] ?? '').toLowerCase();
  const code =
    fontName.includes('courier') ||
    fontName.includes('consolas') ||
    fontName.includes('mono') ||
    fontName.includes('menlo');

  let text = '';
  for (const child of childElements(runEl)) {
    if (child.name === 't' || child.name === 'delText') {
      text += textOf(child);
    } else if (child.name === 'tab') {
      text += '\t';
    } else if (child.name === 'br' || child.name === 'cr') {
      text += '\n';
    } else if (child.name === 'drawing' || child.name === 'pict') {
      for (const blip of findDescendants(child, 'blip')) {
        const embed = blip.attrs['embed'] ?? blip.attrs['id'];
        if (embed) embedIds.push(embed);
      }
      for (const imgData of findDescendants(child, 'imagedata')) {
        const embed = imgData.attrs['id'] ?? imgData.attrs['embed'];
        if (embed) embedIds.push(embed);
      }
    }
  }
  if (text) {
    runs.push({
      text,
      ...(bold ? { bold: true } : {}),
      ...(italic ? { italic: true } : {}),
      ...(underline ? { underline: true } : {}),
      ...(strike ? { strike: true } : {}),
      ...(code ? { code: true } : {}),
      ...(href ? { href } : {}),
    });
  }
  return { runs, embedIds };
}

function headingLevelFor(pPr: XmlEl | null): 1 | 2 | 3 | 4 | null {
  if (!pPr) return null;
  const styleVal = firstChild(pPr, 'pStyle')?.attrs['val'] ?? '';
  const m = /(?:heading|t[ií]tulo|head)\s*([1-6])/i.exec(styleVal);
  if (m) {
    const n = Number(m[1]);
    return (n <= 1 ? 1 : n === 2 ? 2 : n === 3 ? 3 : 4) as 1 | 2 | 3 | 4;
  }
  if (/^title$/i.test(styleVal)) return 1;
  if (/^subtitle$/i.test(styleVal)) return 2;
  const outline = firstChild(pPr, 'outlineLvl')?.attrs['val'];
  if (outline !== undefined && /^\d+$/.test(outline)) {
    const n = Number(outline) + 1;
    if (n >= 1 && n <= 4) return n as 1 | 2 | 3 | 4;
  }
  return null;
}

function parseParagraph(
  pEl: XmlEl,
  rels: Map<string, { target: string; type: string }>,
  orderedNums: Set<string>,
  resolveImage: (relId: string) => DocxImage | null,
): DocxBlock | null {
  const pPr = firstChild(pEl, 'pPr');
  const runs: DocxRun[] = [];
  const images: DocxImage[] = [];

  for (const child of childElements(pEl)) {
    if (child.name === 'r') {
      const parsed = parseRunElement(child);
      runs.push(...parsed.runs);
      for (const id of parsed.embedIds) {
        const img = resolveImage(id);
        if (img) images.push(img);
      }
    } else if (child.name === 'hyperlink') {
      const relId = child.attrs['id'];
      const target = relId ? rels.get(relId)?.target : undefined;
      const safe = target ? parseSafeUrl(target)?.toString() : undefined;
      for (const r of childElements(child, 'r')) {
        const parsed = parseRunElement(r, safe);
        runs.push(...parsed.runs);
      }
    } else if (child.name === 'ins') {
      for (const r of childElements(child, 'r')) {
        const parsed = parseRunElement(r);
        runs.push(...parsed.runs);
      }
    }
  }

  const text = runs
    .map((r) => r.text)
    .join('')
    .trim();
  if (!text && images.length === 0) return null;

  const numPr = pPr ? firstChild(pPr, 'numPr') : null;
  if (numPr && text) {
    const numId = firstChild(numPr, 'numId')?.attrs['val'] ?? '';
    const ilvl = Number(firstChild(numPr, 'ilvl')?.attrs['val'] ?? '0') || 0;
    return {
      kind: 'list-item',
      ordered: orderedNums.has(numId),
      level: Math.min(4, Math.max(0, ilvl)),
      runs,
      text,
    };
  }

  const level = headingLevelFor(pPr);
  if (level && text) return { kind: 'heading', level, runs, text };

  return {
    kind: 'paragraph',
    runs,
    text,
    ...(images.length > 0 ? { images } : {}),
  };
}

function parseTable(tblEl: XmlEl): DocxBlock | null {
  const rows: string[][] = [];
  for (const tr of childElements(tblEl, 'tr')) {
    const cells: string[] = [];
    for (const tc of childElements(tr, 'tc')) {
      const parts: string[] = [];
      for (const p of childElements(tc, 'p')) {
        let line = '';
        for (const r of findDescendants(p, 'r')) {
          for (const ch of childElements(r)) {
            if (ch.name === 't') line += textOf(ch);
            else if (ch.name === 'br' || ch.name === 'cr') line += '\n';
          }
        }
        if (line.trim()) parts.push(line.trim());
      }
      cells.push(parts.join('\n'));
    }
    if (cells.length > 0) rows.push(cells);
  }
  return rows.length > 0 ? { kind: 'table', rows } : null;
}

/** Parse a `.docx` binary buffer locally into structured blocks and plain text. */
export function parseDocxBytes(
  bytes: Uint8Array,
  options: { includeImages?: boolean } = {},
): ParsedDocx {
  const includeImages = options.includeImages ?? true;
  const archive = unzipSync(bytes);
  const docEntry = archive['word/document.xml'];
  if (!docEntry) throw new Error('Invalid DOCX: missing word/document.xml');

  const docXml = strFromU8(docEntry);
  const relsXml = archive['word/_rels/document.xml.rels']
    ? strFromU8(archive['word/_rels/document.xml.rels'])
    : null;
  const numberingXml = archive['word/numbering.xml']
    ? strFromU8(archive['word/numbering.xml'])
    : null;

  const rels = extractRels(relsXml);
  const orderedNums = extractNumberingOrdered(numberingXml);
  const objectUrls: string[] = [];
  const resolvedImages = new Map<string, DocxImage | null>();

  const resolveImage = (relId: string): DocxImage | null => {
    if (!includeImages) return null;
    if (resolvedImages.has(relId)) return resolvedImages.get(relId) ?? null;
    const rel = rels.get(relId);
    if (!rel) {
      resolvedImages.set(relId, null);
      return null;
    }
    const normalized = rel.target.replace(/^\/+/, '').replace(/^word\//, '');
    const mediaBytes = archive[`word/${normalized}`] ?? archive[rel.target.replace(/^\/+/, '')];
    if (!mediaBytes) {
      resolvedImages.set(relId, null);
      return null;
    }
    const ext = normalized.split('.').pop()?.toLowerCase() ?? '';
    const mime = IMAGE_MIME[ext];
    if (!mime) {
      resolvedImages.set(relId, null);
      return null;
    }
    const url = URL.createObjectURL(new Blob([mediaBytes as BlobPart], { type: mime }));
    objectUrls.push(url);
    const img: DocxImage = { src: url, alt: normalized.split('/').pop() ?? 'imagem' };
    resolvedImages.set(relId, img);
    return img;
  };

  const tree = parseXml(docXml);
  const bodyEl = findDescendants(tree, 'body')[0];
  if (!bodyEl) return { blocks: [], plainText: '', wordCount: 0, paragraphCount: 0, objectUrls };

  const blocks: DocxBlock[] = [];
  for (const child of childElements(bodyEl)) {
    if (child.name === 'p') {
      const parsed = parseParagraph(child, rels, orderedNums, resolveImage);
      if (parsed) blocks.push(parsed);
    } else if (child.name === 'tbl') {
      const table = parseTable(child);
      if (table) blocks.push(table);
    }
  }

  const lines: string[] = [];
  for (const b of blocks) {
    if (b.kind === 'table') {
      lines.push(b.rows.map((r) => r.join(' · ')).join('\n'));
    } else if (b.text) {
      lines.push(b.text);
    }
  }
  const plainText = lines.join('\n\n').trim();
  const words = plainText ? plainText.split(/\s+/).filter(Boolean).length : 0;
  return {
    blocks,
    plainText,
    wordCount: words,
    paragraphCount: blocks.length,
    objectUrls,
  };
}

/** Extract plain text quickly from a `.docx` file without creating image URLs (for search indexing). */
export function extractDocxPlainText(bytes: Uint8Array): string {
  return parseDocxBytes(bytes, { includeImages: false }).plainText;
}

/** Convert parsed `.docx` blocks into an editable Omnory rich-text document. */
export function docxToRichDoc(parsed: ParsedDocx): RichNode {
  const runsToNodes = (runs: readonly DocxRun[]): RichNode[] =>
    runs
      .filter((r) => r.text.length > 0)
      .map((r) => {
        const marks: { type: string; attrs?: Record<string, unknown> }[] = [];
        if (r.bold) marks.push({ type: 'bold' });
        if (r.italic) marks.push({ type: 'italic' });
        if (r.strike) marks.push({ type: 'strike' });
        if (r.code) marks.push({ type: 'code' });
        if (r.href) marks.push({ type: 'link', attrs: { href: r.href } });
        return marks.length > 0
          ? { type: 'text', text: r.text, marks }
          : { type: 'text', text: r.text };
      });

  const content: RichNode[] = [];
  for (const block of parsed.blocks) {
    if (block.kind === 'heading') {
      content.push({
        type: 'heading',
        attrs: { level: Math.min(3, block.level) },
        content: runsToNodes(block.runs),
      });
    } else if (block.kind === 'paragraph') {
      if (block.runs.length > 0) {
        content.push({ type: 'paragraph', content: runsToNodes(block.runs) });
      }
    } else if (block.kind === 'list-item') {
      const listType = block.ordered ? 'orderedList' : 'bulletList';
      const prev = content[content.length - 1];
      const item: RichNode = {
        type: 'listItem',
        content: [{ type: 'paragraph', content: runsToNodes(block.runs) }],
      };
      if (prev && prev.type === listType && prev.content) {
        prev.content.push(item);
      } else {
        content.push({ type: listType, content: [item] });
      }
    } else if (block.kind === 'table') {
      for (const row of block.rows) {
        content.push({
          type: 'paragraph',
          content: [{ type: 'text', text: row.join('  |  ') }],
        });
      }
    }
  }
  return {
    type: 'doc',
    content: content.length > 0 ? content : [{ type: 'paragraph' }],
  };
}
