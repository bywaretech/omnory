import { describe, expect, it } from 'vitest';
import {
  arrowStrokes,
  clientToSvgPoint,
  computeStudioViewBox,
  ellipsePoints,
  hitTestStroke,
  rectPoints,
} from './ink-helpers';

describe('ink studio helpers', () => {
  it('generates closed shapes and arrow strokes', () => {
    const rect = rectPoints(10, 20, 110, 80);
    expect(rect).toEqual([10, 20, 110, 20, 110, 80, 10, 80, 10, 20]);
    const oval = ellipsePoints(0, 0, 100, 60, 16);
    expect(oval.length).toBe(34);
    const arrow = arrowStrokes(0, 0, 100, 0, 4, 'accent');
    expect(arrow).toHaveLength(2);
    expect(arrow[0]?.points).toEqual([0, 0, 100, 0]);
  });

  it('hit-tests strokes accurately for erasing', () => {
    const stroke = { points: [0, 0, 100, 0], width: 4, color: 'ink' as const };
    expect(hitTestStroke(stroke, 50, 5, 10)).toBe(true);
    expect(hitTestStroke(stroke, 50, 40, 10)).toBe(false);
  });

  it('maps client coordinates accurately under xMidYMid meet letterboxing', () => {
    const viewBox = { x: 0, y: 0, w: 1000, h: 500 };
    // Stage is taller than viewBox (1000x700 -> vertical letterbox of 100px top and bottom)
    const rect = { left: 50, top: 20, width: 1000, height: 700 };
    expect(clientToSvgPoint(50, 120, rect, viewBox)).toEqual({ x: 0, y: 0 });
    expect(clientToSvgPoint(550, 370, rect, viewBox)).toEqual({ x: 500, y: 250 });
    expect(clientToSvgPoint(1050, 620, rect, viewBox)).toEqual({ x: 1000, y: 500 });
  });

  it('computes a stage-aspect viewBox centered on existing strokes without clipping', () => {
    const strokes = [{ points: [10, 10, 210, 110], width: 4, color: 'ink' as const }];
    const vb = computeStudioViewBox(strokes, 1000, 600);
    expect(vb.w).toBe(1000);
    expect(vb.h).toBe(600);
    // Centered on stroke midpoint (110, 60)
    expect(vb.x).toBe(-390);
    expect(vb.y).toBe(-240);
    // Larger drawing scales uniformly to fit stage aspect ratio
    const big = [{ points: [0, 0, 2000, 600], width: 4, color: 'ink' as const }];
    const bigVb = computeStudioViewBox(big, 1000, 500, 50);
    expect(bigVb.w / bigVb.h).toBeCloseTo(2, 4);
    expect(bigVb.w).toBeGreaterThanOrEqual(2100);
  });
});
