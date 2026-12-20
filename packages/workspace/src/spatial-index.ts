import RBush from 'rbush';
import type { Rect } from './geometry';

interface Entry {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  id: string;
}

export type IntersectionMode = 'intersect' | 'contain';

export class SpatialIndex {
  private readonly tree = new RBush<Entry>(16);
  private readonly entries = new Map<string, Entry>();

  get size(): number {
    return this.entries.size;
  }

  upsert(id: string, r: Rect): void {
    const existing = this.entries.get(id);
    if (existing) {
      if (
        existing.minX === r.x &&
        existing.minY === r.y &&
        existing.maxX === r.x + r.w &&
        existing.maxY === r.y + r.h
      ) {
        return;
      }
      this.tree.remove(existing);
    }
    const entry: Entry = { minX: r.x, minY: r.y, maxX: r.x + r.w, maxY: r.y + r.h, id };
    this.entries.set(id, entry);
    this.tree.insert(entry);
  }

  remove(id: string): void {
    const existing = this.entries.get(id);
    if (!existing) return;
    this.tree.remove(existing);
    this.entries.delete(id);
  }

  clear(): void {
    this.tree.clear();
    this.entries.clear();
  }

  load(items: Iterable<{ id: string; rect: Rect }>): void {
    this.clear();
    const batch: Entry[] = [];
    for (const { id, rect: r } of items) {
      const entry = { minX: r.x, minY: r.y, maxX: r.x + r.w, maxY: r.y + r.h, id };
      this.entries.set(id, entry);
      batch.push(entry);
    }
    this.tree.load(batch);
  }

  search(area: Rect, mode: IntersectionMode = 'intersect'): string[] {
    const hits = this.tree.search({
      minX: area.x,
      minY: area.y,
      maxX: area.x + area.w,
      maxY: area.y + area.h,
    });
    if (mode === 'intersect') return hits.map((hit) => hit.id);
    return hits
      .filter(
        (hit) =>
          hit.minX >= area.x &&
          hit.minY >= area.y &&
          hit.maxX <= area.x + area.w &&
          hit.maxY <= area.y + area.h,
      )
      .map((hit) => hit.id);
  }

  collides(area: Rect, ignore?: ReadonlySet<string>): boolean {
    const hits = this.tree.search({
      minX: area.x,
      minY: area.y,
      maxX: area.x + area.w,
      maxY: area.y + area.h,
    });
    return hits.some((hit) => !ignore?.has(hit.id));
  }

  bounds(): Rect | null {
    if (this.entries.size === 0) return null;
    const { minX, minY, maxX, maxY } = this.tree.toJSON() as Entry;
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }
}
