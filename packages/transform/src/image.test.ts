import { describe, expect, it } from 'vitest';
import {
  imageResultName,
  imageSourceRect,
  imageTransformPlan,
  type ImageTransformOptions,
} from './image';

const options: ImageTransformOptions = {
  width: 640,
  height: 480,
  mime: 'image/png',
  quality: 0.9,
  background: '#ffffff',
  crop: null,
};

describe('image transformation plans', () => {
  it('validates dimensions, area, quality, MIME and crop before allocating a canvas', () => {
    expect(imageTransformPlan(options)).toEqual(options);
    for (const patch of [
      { width: 0 },
      { width: 2.5 },
      { width: Infinity },
      { width: 8193 },
      { width: 8192, height: 8192 },
      { quality: 2 },
      { background: 'url(https://example.com)' },
      { mime: 'image/gif' },
      { crop: { x: 0.9, y: 0, w: 0.5, h: 1 } },
    ])
      expect(() => imageTransformPlan({ ...options, ...patch } as ImageTransformOptions)).toThrow(
        'transform.invalidInput',
      );
  });
  it('rounds crop coordinates within the source and rejects excessive source dimensions', () => {
    expect(imageSourceRect(900, 220, { x: 0.25, y: 0, w: 0.5, h: 1 })).toEqual({
      x: 225,
      y: 0,
      w: 450,
      h: 220,
    });
    expect(imageSourceRect(1, 1, { x: 0.9, y: 0.9, w: 0.1, h: 0.1 })).toEqual({
      x: 0,
      y: 0,
      w: 1,
      h: 1,
    });
    expect(() => imageSourceRect(32768, 32768, null)).toThrow('transform.invalidInput');
  });
  it('uses safe output names with an extension matching the encoder', () => {
    expect(imageResultName('../foto.jpeg', options)).toBe('foto-640x480.png');
    expect(imageResultName('café.png', { ...options, mime: 'image/jpeg' })).toBe(
      'café-640x480.jpg',
    );
  });
});
