import type { Rect } from './geometry';

export function simplifyPoints(points: readonly number[], tolerance: number): number[] {
  if (points.length <= 4) return [...points];
  const keep = new Uint8Array(points.length / 2);
  keep[0] = 1;
  keep[keep.length - 1] = 1;
  const stack: [number, number][] = [[0, keep.length - 1]];
  const sq = tolerance * tolerance;
  while (stack.length > 0) {
    const [first, last] = stack.pop()!;
    let maxDist = 0;
    let index = -1;
    const ax = points[first * 2]!;
    const ay = points[first * 2 + 1]!;
    const bx = points[last * 2]!;
    const by = points[last * 2 + 1]!;
    for (let i = first + 1; i < last; i++) {
      const d = segmentDistanceSq(points[i * 2]!, points[i * 2 + 1]!, ax, ay, bx, by);
      if (d > maxDist) {
        maxDist = d;
        index = i;
      }
    }
    if (maxDist > sq && index > 0) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  const result: number[] = [];
  keep.forEach((k, i) => {
    if (k) result.push(points[i * 2]!, points[i * 2 + 1]!);
  });
  return result;
}

function segmentDistanceSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  const t =
    lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq));
  const x = ax + t * dx - px;
  const y = ay + t * dy - py;
  return x * x + y * y;
}

export function pointsBounds(points: readonly number[]): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    minX = Math.min(minX, points[i]!);
    maxX = Math.max(maxX, points[i]!);
    minY = Math.min(minY, points[i + 1]!);
    maxY = Math.max(maxY, points[i + 1]!);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function smoothPath(points: readonly number[]): string {
  const f = (n: number) => n.toFixed(1);
  if (points.length < 2) return '';
  if (points.length <= 4) {
    const [x0, y0, x1 = x0!, y1 = y0!] = points;
    return `M ${f(x0!)} ${f(y0!)} L ${f(x1!)} ${f(y1!)}`;
  }
  let d = `M ${f(points[0]!)} ${f(points[1]!)}`;
  for (let i = 2; i < points.length - 2; i += 2) {
    const mx = (points[i]! + points[i + 2]!) / 2;
    const my = (points[i + 1]! + points[i + 3]!) / 2;
    d += ` Q ${f(points[i]!)} ${f(points[i + 1]!)} ${f(mx)} ${f(my)}`;
  }
  d += ` L ${f(points.at(-2)!)} ${f(points.at(-1)!)}`;
  return d;
}
