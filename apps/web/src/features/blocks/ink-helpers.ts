import type { InkColor, InkContent, InkStroke, InkText } from '@omnory/domain';
import { pointsBounds } from '@omnory/workspace';

export type InkTool =
  'select' | 'pen' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'text' | 'eraser' | 'area';

export interface InkViewBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const INK_COLORS: readonly InkColor[] = ['ink', 'accent', 'red', 'green', 'amber'];
export const INK_WIDTHS: readonly number[] = [2, 4, 8, 14];

/** Compute an initial SVG viewBox matching the stage aspect ratio with zero letterboxing. */
export function computeStudioViewBox(
  strokes: readonly InkStroke[],
  stageWidth: number,
  stageHeight: number,
  pad = 48,
): InkViewBox {
  const sw = Math.max(1, stageWidth);
  const sh = Math.max(1, stageHeight);
  const all = strokes.flatMap((s) => s.points);
  if (all.length < 2) return { x: 0, y: 0, w: sw, h: sh };
  const bounds = pointsBounds(all);
  const needW = bounds.w + pad * 2;
  const needH = bounds.h + pad * 2;
  const scale = Math.max(1, needW / sw, needH / sh);
  const w = sw * scale;
  const h = sh * scale;
  const cx = bounds.x + bounds.w / 2;
  const cy = bounds.y + bounds.h / 2;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** Exact inverse projection for `<svg viewBox preserveAspectRatio="xMidYMid meet">`. */
export function clientToSvgPoint(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  viewBox: InkViewBox,
): { x: number; y: number } {
  if (rect.width <= 0 || rect.height <= 0 || viewBox.w <= 0 || viewBox.h <= 0) {
    return { x: viewBox.x, y: viewBox.y };
  }
  const scale = Math.min(rect.width / viewBox.w, rect.height / viewBox.h);
  const renderedW = viewBox.w * scale;
  const renderedH = viewBox.h * scale;
  const offsetX = rect.left + (rect.width - renderedW) / 2;
  const offsetY = rect.top + (rect.height - renderedH) / 2;
  return {
    x: viewBox.x + (clientX - offsetX) / scale,
    y: viewBox.y + (clientY - offsetY) / scale,
  };
}

export function rectPoints(x1: number, y1: number, x2: number, y2: number): number[] {
  return [x1, y1, x2, y1, x2, y2, x1, y2, x1, y1];
}

export function ellipsePoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  segments = 36,
): number[] {
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const rx = Math.abs(x2 - x1) / 2;
  const ry = Math.abs(y2 - y1) / 2;
  const pts: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    pts.push(cx + Math.cos(theta) * rx, cy + Math.sin(theta) * ry);
  }
  return pts;
}

export function arrowStrokes(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  color: InkColor,
): InkStroke[] {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const head = Math.max(14, width * 3.5);
  const ax = x2 - head * Math.cos(angle - Math.PI / 6);
  const ay = y2 - head * Math.sin(angle - Math.PI / 6);
  const bx = x2 - head * Math.cos(angle + Math.PI / 6);
  const by = y2 - head * Math.sin(angle + Math.PI / 6);
  return [
    { points: [x1, y1, x2, y2], width, color },
    { points: [ax, ay, x2, y2, bx, by], width, color },
  ];
}

export function hitTestStroke(stroke: InkStroke, x: number, y: number, radius: number): boolean {
  const pts = stroke.points;
  const r2 = (radius + stroke.width / 2) ** 2;
  for (let i = 0; i < pts.length; i += 2) {
    const dx = pts[i]! - x;
    const dy = pts[i + 1]! - y;
    if (dx * dx + dy * dy <= r2) return true;
    if (i + 2 < pts.length) {
      const ax = pts[i]!;
      const ay = pts[i + 1]!;
      const bx = pts[i + 2]!;
      const by = pts[i + 3]!;
      const abx = bx - ax;
      const aby = by - ay;
      const lenSq = abx * abx + aby * aby;
      const t =
        lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * abx + (y - ay) * aby) / lenSq));
      const px = ax + t * abx - x;
      const py = ay + t * aby - y;
      if (px * px + py * py <= r2) return true;
    }
  }
  return false;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function textBox(label: InkText): Box {
  const lines = label.text.split('\n');
  const longest = Math.max(1, ...lines.map((l) => l.length));
  return {
    x: label.x,
    y: label.y - label.size,
    w: longest * label.size * 0.58,
    h: lines.length * label.size * 1.25,
  };
}

export function strokeBox(stroke: InkStroke): Box {
  const b = pointsBounds(stroke.points);
  const pad = stroke.width / 2;
  return { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 };
}

export function boxesIntersect(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function normalizeBox(x1: number, y1: number, x2: number, y2: number): Box {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}

export function strokeTouchesBox(stroke: InkStroke, box: Box): boolean {
  if (!boxesIntersect(strokeBox(stroke), box)) return false;
  const p = stroke.points;
  for (let i = 0; i + 1 < p.length; i += 2) {
    const x = p[i]!;
    const y = p[i + 1]!;
    if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) return true;
  }
  return false;
}

export function inkContentBounds(content: InkContent): Box | null {
  const boxes = [...content.strokes.filter((s) => s.points.length >= 2).map(strokeBox)];
  for (const label of content.texts ?? []) boxes.push(textBox(label));
  if (boxes.length === 0) return null;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const r = Math.max(...boxes.map((b) => b.x + b.w));
  const bottom = Math.max(...boxes.map((b) => b.y + b.h));
  return { x, y, w: r - x, h: bottom - y };
}

export function translateStroke(stroke: InkStroke, dx: number, dy: number): InkStroke {
  return { ...stroke, points: stroke.points.map((v, i) => v + (i % 2 === 0 ? dx : dy)) };
}
