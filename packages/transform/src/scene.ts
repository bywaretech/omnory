import {
  type Connector,
  contentToPlainText,
  hostOf,
  richToPlainText,
  orderedTableRows,
} from '@omnory/domain';
import {
  arrowHead,
  connectorPath,
  pathData,
  type Rect,
  smoothPath,
  unionRects,
} from '@omnory/workspace';
import type { ExportItem } from './export-types';

export interface SceneTheme {
  background: string;
  surface: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  codeBackground: string;
}

export type FontFamily = 'sans' | 'mono';
export type Measure = (text: string, size: number, family: FontFamily, weight: number) => number;

export type ScenePrimitive =
  | {
      type: 'rect';
      x: number;
      y: number;
      w: number;
      h: number;
      r: number;
      fill: string;
      stroke: string | null;
    }
  | {
      type: 'text';
      x: number;
      y: number;
      text: string;
      size: number;
      family: FontFamily;
      weight: number;
      color: string;
    }
  | {
      type: 'image';
      x: number;
      y: number;
      w: number;
      h: number;
      assetId: string;
      r: number;
      crop: { x: number; y: number; w: number; h: number } | null;
    }
  | { type: 'path'; d: string; stroke: string; width: number; dx: number; dy: number };

export interface Scene {
  width: number;
  height: number;
  background: string;
  primitives: ScenePrimitive[];
}

const PAD = 14;

function wrap(
  text: string,
  width: number,
  size: number,
  family: FontFamily,
  weight: number,
  measure: Measure,
): string[] {
  const out: string[] = [];
  for (const raw of text.split('\n')) {
    const words = raw.split(/(\s+)/);
    let line = '';
    for (const word of words) {
      const next = line + word;
      if (measure(next, size, family, weight) <= width || line.length === 0) {
        if (measure(next, size, family, weight) > width && line.length === 0) {
          let chunk = '';
          for (const char of word) {
            if (measure(chunk + char, size, family, weight) > width && chunk) {
              out.push(chunk);
              chunk = char;
            } else chunk += char;
          }
          line = chunk;
        } else line = next;
      } else {
        out.push(line.trimEnd());
        line = word.trimStart();
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

export function buildScene(
  items: readonly ExportItem[],
  connectors: readonly Connector[],
  theme: SceneTheme,
  measure: Measure,
  padding = 48,
): Scene {
  const placed = items.filter((item) => item.placement);
  const rects = new Map<string, Rect>(
    placed.map((item) => [
      item.block.id,
      { x: item.placement!.x, y: item.placement!.y, w: item.placement!.w, h: item.placement!.h },
    ]),
  );
  const bounds = unionRects([...rects.values()]) ?? { x: 0, y: 0, w: 1, h: 1 };
  const ox = padding - bounds.x;
  const oy = padding - bounds.y;
  const primitives: ScenePrimitive[] = [];

  for (const connector of connectors) {
    const a = rects.get(connector.from);
    const b = rects.get(connector.to);
    if (!a || !b) continue;
    const path = connectorPath(a, b);
    primitives.push({
      type: 'path',
      d: pathData(path),
      stroke: theme.muted,
      width: 1.5,
      dx: ox,
      dy: oy,
    });
    if (connector.end === 'arrow')
      primitives.push({
        type: 'path',
        d: arrowHead(path),
        stroke: theme.muted,
        width: 1.5,
        dx: ox,
        dy: oy,
      });
  }

  const ordered = [...placed].sort((a, b) => a.placement!.z - b.placement!.z);
  for (const item of ordered) {
    const p = item.placement!;
    const x = p.x + ox;
    const y = p.y + oy;
    const content = item.block.content;
    if (content.kind === 'ink') {
      for (const stroke of content.strokes) {
        primitives.push({
          type: 'path',
          d: smoothPath(stroke.points),
          stroke: theme.text,
          width: stroke.width,
          dx: x,
          dy: y,
        });
      }
      for (const label of content.texts ?? []) {
        primitives.push({
          type: 'text',
          x: x + label.x,
          y: y + label.y,
          text: label.text,
          size: label.size,
          family: 'sans',
          color: theme.text,
          weight: 500,
        });
      }
      continue;
    }
    if (content.kind === 'image') {
      primitives.push({
        type: 'image',
        x,
        y,
        w: p.w,
        h: p.h,
        assetId: content.assetId,
        r: 10,
        crop: content.crop,
      });
      continue;
    }
    const isCode = content.kind === 'code';
    primitives.push({
      type: 'rect',
      x,
      y,
      w: p.w,
      h: p.h,
      r: 10,
      fill: isCode ? theme.codeBackground : theme.surface,
      stroke: theme.border,
    });
    const inner = p.w - PAD * 2;
    let cursor = y + PAD;
    const limit = y + p.h - PAD;
    const pushLines = (
      text: string,
      size: number,
      family: FontFamily,
      weight: number,
      color: string,
      leading = 1.5,
    ) => {
      for (const line of wrap(text, inner, size, family, weight, measure)) {
        if (cursor + size * leading > limit + 2) return false;
        primitives.push({
          type: 'text',
          x: x + PAD,
          y: cursor + size,
          text: line,
          size,
          family,
          weight,
          color,
        });
        cursor += size * leading;
      }
      return true;
    };
    const pushTable = (
      rows: string[][],
      header: boolean,
      left: number,
      width: number,
      size = 13,
    ): boolean => {
      const columns = Math.max(1, ...rows.map((r) => r.length));
      const columnWidth = width / columns;
      const tableLimit = content.kind === 'table' ? y + p.h : limit;
      for (const [rowIndex, row] of rows.entries()) {
        const weight = header && rowIndex === 0 ? 600 : 400;
        const cells = Array.from({ length: columns }, (_, col) =>
          wrap(row[col] ?? '', Math.max(1, columnWidth - 16), size, 'sans', weight, measure),
        );
        const height = Math.max(1, ...cells.map((lines) => lines.length)) * size * 1.5 + 12;
        if (cursor + height > tableLimit + 2) return false;
        cells.forEach((lines, col) => {
          primitives.push({
            type: 'rect',
            x: left + col * columnWidth,
            y: cursor,
            w: columnWidth,
            h: height,
            r: 0,
            fill: header && rowIndex === 0 ? theme.codeBackground : theme.surface,
            stroke: theme.border,
          });
          lines.forEach((line, lineIndex) =>
            primitives.push({
              type: 'text',
              x: left + col * columnWidth + 8,
              y: cursor + 6 + size + lineIndex * size * 1.5,
              text: line,
              size,
              family: 'sans',
              weight,
              color: theme.text,
            }),
          );
        });
        cursor += height;
      }
      return true;
    };
    if (content.kind === 'text') {
      for (const node of content.doc.content ?? []) {
        if (node.type === 'table') {
          const rows = (node.content ?? []).map((row) => (row.content ?? []).map(richToPlainText));
          if (
            !pushTable(
              rows,
              (node.content?.[0]?.content ?? []).some((cell) => cell.type === 'tableHeader'),
              x + PAD,
              inner,
              14,
            )
          )
            break;
          cursor += 4;
          continue;
        }
        const level = node.type === 'heading' ? Number(node.attrs?.['level'] ?? 1) : 0;
        const size = level === 1 ? 20 : level === 2 ? 17 : level === 3 ? 15 : 14;
        const text = richToPlainText({ type: 'doc', content: [node] });
        if (
          !pushLines(
            text,
            size,
            node.type === 'codeBlock' ? 'mono' : 'sans',
            level ? 600 : 400,
            theme.text,
          )
        )
          break;
        cursor += 4;
      }
    } else if (content.kind === 'table') {
      cursor = y;
      pushTable(
        orderedTableRows(content).map((r) => r.cells),
        content.header,
        x,
        p.w,
      );
    } else if (content.kind === 'link') {
      pushLines(content.title || hostOf(content.url), 14, 'sans', 600, theme.text);
      pushLines(content.url, 12, 'sans', 400, theme.accent);
      if (content.note) pushLines(content.note, 13, 'sans', 400, theme.muted);
    } else if (content.kind === 'file') {
      pushLines(content.name, 14, 'sans', 600, theme.text);
      pushLines(content.mime, 12, 'sans', 400, theme.muted);
    } else {
      pushLines(
        contentToPlainText(content),
        isCode ? 12 : 14,
        isCode ? 'mono' : 'sans',
        400,
        theme.text,
        isCode ? 1.55 : 1.5,
      );
    }
  }
  return {
    width: Math.ceil(bounds.w + padding * 2),
    height: Math.ceil(bounds.h + padding * 2),
    background: theme.background,
    primitives,
  };
}

const escapeXml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!,
  );

const FAMILY: Record<FontFamily, string> = {
  sans: "Inter, 'Segoe UI', system-ui, sans-serif",
  mono: "'JetBrains Mono', ui-monospace, Menlo, monospace",
};

export function sceneToSvg(scene: Scene, imageHref: (assetId: string) => string | null): string {
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.width}" height="${scene.height}" viewBox="0 0 ${scene.width} ${scene.height}">`,
    `<rect width="100%" height="100%" fill="${escapeXml(scene.background)}"/>`,
  ];
  let clip = 0;
  for (const p of scene.primitives) {
    if (p.type === 'rect') {
      parts.push(
        `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="${p.r}" fill="${escapeXml(p.fill)}"${p.stroke ? ` stroke="${escapeXml(p.stroke)}"` : ''}/>`,
      );
    } else if (p.type === 'text') {
      parts.push(
        `<text x="${p.x.toFixed(1)}" y="${p.y.toFixed(1)}" font-family="${escapeXml(FAMILY[p.family])}" font-size="${p.size}" font-weight="${p.weight}" fill="${escapeXml(p.color)}" xml:space="preserve">${escapeXml(p.text)}</text>`,
      );
    } else if (p.type === 'path') {
      parts.push(
        `<path d="${escapeXml(p.d)}" transform="translate(${p.dx.toFixed(1)} ${p.dy.toFixed(1)})" fill="none" stroke="${escapeXml(p.stroke)}" stroke-width="${p.width}" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
    } else {
      const href = imageHref(p.assetId);
      if (!href || !/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(href)) continue;
      const id = `c${clip++}`;
      parts.push(
        `<clipPath id="${id}"><rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="${p.r}"/></clipPath>`,
        `<image href="${href}" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})"/>`,
      );
    }
  }
  parts.push('</svg>');
  return parts.join('\n');
}
