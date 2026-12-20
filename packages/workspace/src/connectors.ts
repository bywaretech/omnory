import { center, type Point, type Rect } from './geometry';

export interface ConnectorPath {
  start: Point;
  end: Point;
  c1: Point;
  c2: Point;
  mid: Point;
}

function anchor(r: Rect, toward: Point): { point: Point; normal: Point } {
  const c = center(r);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (Math.abs(dx) * r.h > Math.abs(dy) * r.w) {
    const side = dx > 0 ? 1 : -1;
    return { point: { x: c.x + (side * r.w) / 2, y: c.y }, normal: { x: side, y: 0 } };
  }
  const side = dy > 0 ? 1 : -1;
  return { point: { x: c.x, y: c.y + (side * r.h) / 2 }, normal: { x: 0, y: side } };
}

export function connectorPath(from: Rect, to: Rect | Point): ConnectorPath {
  const targetCenter = 'w' in to ? center(to) : to;
  const a = anchor(from, targetCenter);
  const b =
    'w' in to
      ? anchor(to, center(from))
      : { point: to, normal: { x: -a.normal.x, y: -a.normal.y } };
  const dist = Math.hypot(b.point.x - a.point.x, b.point.y - a.point.y);
  const handle = Math.min(160, Math.max(24, dist * 0.4));
  const c1 = { x: a.point.x + a.normal.x * handle, y: a.point.y + a.normal.y * handle };
  const c2 = { x: b.point.x + b.normal.x * handle, y: b.point.y + b.normal.y * handle };
  const mid = {
    x: 0.125 * a.point.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * b.point.x,
    y: 0.125 * a.point.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * b.point.y,
  };
  return { start: a.point, end: b.point, c1, c2, mid };
}

export function pathData(p: ConnectorPath): string {
  const f = (n: number) => n.toFixed(1);
  return `M ${f(p.start.x)} ${f(p.start.y)} C ${f(p.c1.x)} ${f(p.c1.y)}, ${f(p.c2.x)} ${f(p.c2.y)}, ${f(p.end.x)} ${f(p.end.y)}`;
}

export function arrowHead(p: ConnectorPath, size = 9): string {
  const angle = Math.atan2(p.end.y - p.c2.y, p.end.x - p.c2.x);
  const left = {
    x: p.end.x - size * Math.cos(angle - 0.45),
    y: p.end.y - size * Math.sin(angle - 0.45),
  };
  const right = {
    x: p.end.x - size * Math.cos(angle + 0.45),
    y: p.end.y - size * Math.sin(angle + 0.45),
  };
  const f = (n: number) => n.toFixed(1);
  return `M ${f(left.x)} ${f(left.y)} L ${f(p.end.x)} ${f(p.end.y)} L ${f(right.x)} ${f(right.y)}`;
}
