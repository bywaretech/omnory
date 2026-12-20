import { inflate, type Point, type Rect, type Size } from './geometry';
import type { SpatialIndex } from './spatial-index';

const GAP = 24;

export function findFreeSpot(index: SpatialIndex, desired: Rect, maxRings = 40): Point {
  const padded = (r: Rect) => inflate(r, GAP / 2);
  if (!index.collides(padded(desired))) return { x: desired.x, y: desired.y };
  const stepX = Math.max(48, desired.w / 2);
  const stepY = Math.max(48, desired.h / 2);
  for (let ring = 1; ring <= maxRings; ring++) {
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.abs(dx) !== ring && Math.abs(dy) !== ring) continue;
        const candidate = { ...desired, x: desired.x + dx * stepX, y: desired.y + dy * stepY };
        if (!index.collides(padded(candidate))) return { x: candidate.x, y: candidate.y };
      }
    }
  }
  return { x: desired.x, y: desired.y + maxRings * stepY };
}

export function packItems(index: SpatialIndex, origin: Point, sizes: readonly Size[]): Point[] {
  if (sizes.length === 0) return [];
  const columns = Math.max(1, Math.ceil(Math.sqrt(sizes.length)));
  const rows: Size[][] = [];
  sizes.forEach((size, i) => {
    const row = Math.floor(i / columns);
    (rows[row] ??= []).push(size);
  });
  const totalW = Math.max(
    ...rows.map((row) => row.reduce((sum, s) => sum + s.w, 0) + GAP * (row.length - 1)),
  );
  const totalH =
    rows.reduce((sum, row) => sum + Math.max(...row.map((s) => s.h)), 0) + GAP * (rows.length - 1);
  const start = findFreeSpot(index, {
    x: origin.x - totalW / 2,
    y: origin.y - totalH / 2,
    w: totalW,
    h: totalH,
  });
  const result: Point[] = [];
  let y = start.y;
  for (const row of rows) {
    let x = start.x;
    for (const size of row) {
      result.push({ x, y });
      x += size.w + GAP;
    }
    y += Math.max(...row.map((s) => s.h)) + GAP;
  }
  return result;
}

export function readingOrder<T extends { rect: Rect }>(
  items: readonly T[],
  rowTolerance = 40,
): T[] {
  const sorted = [...items].sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x);
  const rows: T[][] = [];
  for (const item of sorted) {
    const row = rows.at(-1);
    const rowTop = row?.[0]?.rect.y;
    if (row && rowTop !== undefined && item.rect.y - rowTop <= rowTolerance) row.push(item);
    else rows.push([item]);
  }
  return rows.flatMap((row) => row.sort((a, b) => a.rect.x - b.rect.x));
}

export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';

export function align(rects: ReadonlyMap<string, Rect>, mode: AlignMode): Map<string, Point> {
  const values = [...rects.values()];
  const result = new Map<string, Point>();
  if (values.length < 2) return result;
  const minX = Math.min(...values.map((r) => r.x));
  const maxX = Math.max(...values.map((r) => r.x + r.w));
  const minY = Math.min(...values.map((r) => r.y));
  const maxY = Math.max(...values.map((r) => r.y + r.h));
  for (const [id, r] of rects) {
    const p = { x: r.x, y: r.y };
    if (mode === 'left') p.x = minX;
    if (mode === 'right') p.x = maxX - r.w;
    if (mode === 'hcenter') p.x = (minX + maxX) / 2 - r.w / 2;
    if (mode === 'top') p.y = minY;
    if (mode === 'bottom') p.y = maxY - r.h;
    if (mode === 'vcenter') p.y = (minY + maxY) / 2 - r.h / 2;
    result.set(id, p);
  }
  return result;
}

export function distribute(rects: ReadonlyMap<string, Rect>, axis: 'x' | 'y'): Map<string, Point> {
  const entries = [...rects.entries()].sort(([, a], [, b]) => a[axis] - b[axis]);
  const result = new Map<string, Point>();
  if (entries.length < 3) return result;
  const size = axis === 'x' ? 'w' : 'h';
  const first = entries[0]![1];
  const last = entries.at(-1)![1];
  const span = last[axis] + last[size] - first[axis];
  const occupied = entries.reduce((sum, [, r]) => sum + r[size], 0);
  const gap = (span - occupied) / (entries.length - 1);
  let cursor = first[axis];
  for (const [id, r] of entries) {
    result.set(id, axis === 'x' ? { x: cursor, y: r.y } : { x: r.x, y: cursor });
    cursor += r[size] + gap;
  }
  return result;
}
