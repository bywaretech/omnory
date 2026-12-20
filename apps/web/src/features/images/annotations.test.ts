import { describe, expect, it } from 'vitest';
import { contentSchema } from '@omnory/domain';
import {
  annotationSummary,
  curvedArrowControlPoint,
  extractHashtags,
  moveAnnotation,
  normalizeRect,
  resizeAnnotation,
} from './annotations';

describe('image annotations', () => {
  it('validates optional image annotations including ocr regions and curved arrows', () => {
    const parsed = contentSchema.parse({
      kind: 'image',
      assetId: '00000000-0000-4000-8000-000000000001',
      name: 'hero.png',
      mime: 'image/png',
      alt: '',
      width: 800,
      height: 400,
      ocr: null,
      crop: null,
      annotations: [
        {
          id: 'a1',
          kind: 'ocr',
          x: 0.5,
          y: 0.1,
          w: 0.35,
          h: 0.2,
          ocrText: 'ALPINE NATIONAL PARK',
          color: '#38bdf8',
          opacity: 0.9,
          thickness: 3,
          fill: true,
          rounded: true,
          visible: true,
        },
        {
          id: 'a2',
          kind: 'arrow',
          x: 0.2,
          y: 0.2,
          x2: 0.4,
          y2: 0.5,
          curved: true,
          color: '#eab308',
          opacity: 0.9,
          thickness: 4,
          visible: true,
        },
      ],
    });
    expect(parsed.kind).toBe('image');
    if (parsed.kind === 'image') expect(parsed.annotations).toHaveLength(2);
  });

  it('normalizes drag coordinates, clamps movement, and resizes via corner handles', () => {
    expect(normalizeRect(0.8, 0.7, 0.2, 0.3)).toEqual({ x: 0.2, y: 0.3, w: 0.6, h: 0.4 });
    const base = {
      id: 'a1',
      kind: 'highlight' as const,
      x: 0.2,
      y: 0.2,
      w: 0.3,
      h: 0.3,
      color: '#8b5cf6',
      opacity: 0.8,
      thickness: 4,
      visible: true,
    };
    const moved = moveAnnotation(base, 0.9, -0.5);
    expect(moved.x).toBe(0.7);
    expect(moved.y).toBe(0);

    const resized = resizeAnnotation(base, 'se', 0.8, 0.75);
    expect(resized.w).toBe(0.6);
    expect(resized.h).toBe(0.55);

    const cp = curvedArrowControlPoint(100, 100, 300, 100);
    expect(cp.cx).toBe(200);
    expect(cp.cy).toBeGreaterThan(100);

    expect(
      annotationSummary(
        {
          id: 't1',
          kind: 'text',
          x: 0.1,
          y: 0.1,
          text: 'Improve reflection',
          color: '#8b5cf6',
          opacity: 1,
          thickness: 4,
          visible: true,
        },
        () => 'Text',
      ),
    ).toBe('Text — Improve reflection');
  });

  it('extracts unique hashtags from note text', () => {
    expect(extractHashtags('Edit hero #campaign #visuals #campaign #ação')).toEqual([
      'campaign',
      'visuals',
      'ação',
    ]);
    expect(extractHashtags('# Heading without tag')).toEqual([]);
  });
});
