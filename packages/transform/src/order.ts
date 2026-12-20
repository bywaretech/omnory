import { readingOrder } from '@omnory/workspace';
import type { ExportItem, ExportOrder } from './export-types';

export function orderItems(
  items: readonly ExportItem[],
  order: ExportOrder,
  manual?: readonly string[],
): ExportItem[] {
  if (order === 'selection') return [...items];
  if (order === 'manual' && manual) {
    const rank = new Map(manual.map((id, i) => [id, i]));
    return [...items].sort((a, b) => (rank.get(a.block.id) ?? 1e9) - (rank.get(b.block.id) ?? 1e9));
  }
  const withRects = items.map((item) => ({
    item,
    rect: item.placement
      ? { x: item.placement.x, y: item.placement.y, w: item.placement.w, h: item.placement.h }
      : { x: 0, y: item.block.createdAt, w: 0, h: 0 },
  }));
  return readingOrder(withRects).map((entry) => entry.item);
}

export function checkAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
}
