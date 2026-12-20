import type { Rect } from './geometry';

export interface Guide {
  axis: 'x' | 'y';
  position: number;
  from: number;
  to: number;
}

export interface SnapResult {
  dx: number;
  dy: number;
  guides: Guide[];
}

const xs = (r: Rect) => [r.x, r.x + r.w / 2, r.x + r.w];
const ys = (r: Rect) => [r.y, r.y + r.h / 2, r.y + r.h];

export function snapRect(moving: Rect, candidates: readonly Rect[], threshold: number): SnapResult {
  let bestX: { delta: number; position: number } | null = null;
  let bestY: { delta: number; position: number } | null = null;
  const movingXs = xs(moving);
  const movingYs = ys(moving);
  for (const candidate of candidates) {
    for (const cx of xs(candidate)) {
      for (const mx of movingXs) {
        const delta = cx - mx;
        if (Math.abs(delta) <= threshold && (!bestX || Math.abs(delta) < Math.abs(bestX.delta))) {
          bestX = { delta, position: cx };
        }
      }
    }
    for (const cy of ys(candidate)) {
      for (const my of movingYs) {
        const delta = cy - my;
        if (Math.abs(delta) <= threshold && (!bestY || Math.abs(delta) < Math.abs(bestY.delta))) {
          bestY = { delta, position: cy };
        }
      }
    }
  }
  const dx = bestX?.delta ?? 0;
  const dy = bestY?.delta ?? 0;
  const snapped = { ...moving, x: moving.x + dx, y: moving.y + dy };
  const guides: Guide[] = [];
  if (bestX) {
    const related = candidates.filter((c) => xs(c).some((v) => Math.abs(v - bestX.position) < 0.5));
    const top = Math.min(snapped.y, ...related.map((c) => c.y));
    const bottom = Math.max(snapped.y + snapped.h, ...related.map((c) => c.y + c.h));
    guides.push({ axis: 'x', position: bestX.position, from: top, to: bottom });
  }
  if (bestY) {
    const related = candidates.filter((c) => ys(c).some((v) => Math.abs(v - bestY.position) < 0.5));
    const left = Math.min(snapped.x, ...related.map((c) => c.x));
    const right = Math.max(snapped.x + snapped.w, ...related.map((c) => c.x + c.w));
    guides.push({ axis: 'y', position: bestY.position, from: left, to: right });
  }
  return { dx, dy, guides };
}
