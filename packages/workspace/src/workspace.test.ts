import { describe, expect, it } from 'vitest';
import { fitRect, screenToWorld, worldToScreen, zoomAt } from './camera';
import { findFreeSpot, packItems, readingOrder } from './layout';
import { snapRect } from './snapping';
import { SpatialIndex } from './spatial-index';

describe('camera', () => {
  it('is invertible', () => {
    const camera = { x: 120.5, y: -340, zoom: 1.75 };
    const p = { x: 333, y: 41 };
    const back = worldToScreen(camera, screenToWorld(camera, p));
    expect(back.x).toBeCloseTo(p.x);
    expect(back.y).toBeCloseTo(p.y);
  });

  it('zooms anchored at the cursor', () => {
    const camera = { x: 0, y: 0, zoom: 1 };
    const anchor = { x: 400, y: 300 };
    const before = screenToWorld(camera, anchor);
    const after = screenToWorld(zoomAt(camera, anchor, 2.5), anchor);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('fits a rect within the viewport', () => {
    const camera = fitRect({ x: 1000, y: 1000, w: 2000, h: 1000 }, { w: 1000, h: 800 }, 50);
    expect(camera.zoom).toBeCloseTo(0.45);
  });
});

describe('spatial index and layout', () => {
  it('queries by intersection and containment', () => {
    const index = new SpatialIndex();
    index.upsert('a', { x: 0, y: 0, w: 100, h: 100 });
    index.upsert('b', { x: 150, y: 0, w: 100, h: 100 });
    expect(index.search({ x: 50, y: 50, w: 150, h: 10 }).sort()).toEqual(['a', 'b']);
    expect(index.search({ x: -10, y: -10, w: 130, h: 130 }, 'contain')).toEqual(['a']);
    index.upsert('a', { x: 500, y: 500, w: 10, h: 10 });
    expect(index.search({ x: 0, y: 0, w: 100, h: 100 })).toEqual([]);
  });

  it('places new items in free space', () => {
    const index = new SpatialIndex();
    index.upsert('a', { x: 0, y: 0, w: 300, h: 100 });
    const spot = findFreeSpot(index, { x: 0, y: 0, w: 300, h: 100 });
    expect(index.collides({ ...spot, w: 300, h: 100 })).toBe(false);
  });

  it('packs multiple pasted items without overlap', () => {
    const index = new SpatialIndex();
    const sizes = Array.from({ length: 7 }, () => ({ w: 200, h: 150 }));
    const points = packItems(index, { x: 0, y: 0 }, sizes);
    const rects = points.map((p, i) => ({ ...p, ...sizes[i]! }));
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i]!;
        const b = rects[j]!;
        const overlap = a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
        expect(overlap).toBe(false);
      }
    }
  });

  it('sorts in reading order', () => {
    const items = [
      { id: 'c', rect: { x: 0, y: 300, w: 10, h: 10 } },
      { id: 'b', rect: { x: 400, y: 10, w: 10, h: 10 } },
      { id: 'a', rect: { x: 0, y: 0, w: 10, h: 10 } },
    ];
    expect(readingOrder(items).map((i) => i.id)).toEqual(['a', 'b', 'c']);
  });

  it('snaps edges within threshold', () => {
    const result = snapRect({ x: 103, y: 400, w: 50, h: 50 }, [{ x: 100, y: 0, w: 80, h: 80 }], 6);
    expect(result.dx).toBe(-3);
    expect(result.guides[0]?.axis).toBe('x');
  });
});
