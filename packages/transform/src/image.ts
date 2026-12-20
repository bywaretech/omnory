import { type CropRect, DomainError } from '@omnory/domain';
import { z } from 'zod/mini';
import { sanitizeFileName } from './names';

z.config({ jitless: true });

export const MAX_IMAGE_SOURCE_BYTES = 64 * 1024 * 1024;
export const MAX_IMAGE_SIDE = 8192;
export const MAX_IMAGE_PIXELS = 16_000_000;
export const IMAGE_FORMATS = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type ImageFormat = (typeof IMAGE_FORMATS)[number];

export interface ImageTransformOptions {
  width: number;
  height: number;
  mime: ImageFormat;
  quality: number;
  background: string;
  crop: CropRect | null;
  rotation?: 0 | 90 | 180 | 270;
  flipX?: boolean;
  flipY?: boolean;
  brightness?: number;
  contrast?: number;
  grayscale?: number;
}

const range = (min: number, max: number) => z.number().check(z.gte(min), z.lte(max));
const unit = range(0, 1);
const side = z.int().check(z.gte(1), z.lte(MAX_IMAGE_SIDE));
const schema = z
  .object({
    width: side,
    height: side,
    mime: z.enum(IMAGE_FORMATS),
    quality: range(0.1, 1),
    background: z.string().check(z.regex(/^#[0-9a-f]{6}$/i)),
    rotation: z.optional(z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)])),
    flipX: z.optional(z.boolean()),
    flipY: z.optional(z.boolean()),
    brightness: z.optional(range(0, 200)),
    contrast: z.optional(range(0, 200)),
    grayscale: z.optional(range(0, 100)),
    crop: z.nullable(
      z
        .object({ x: unit, y: unit, w: unit.check(z.positive()), h: unit.check(z.positive()) })
        .check(z.refine((r) => r.x + r.w <= 1.000001 && r.y + r.h <= 1.000001)),
    ),
  })
  .check(z.refine((o) => o.width * o.height <= MAX_IMAGE_PIXELS));

export function imageTransformPlan(options: ImageTransformOptions): ImageTransformOptions {
  const result = schema.safeParse(options);
  if (!result.success) throw new DomainError('transform.invalidInput', { reason: 'image limits' });
  return result.data;
}

export function imageSourceRect(width: number, height: number, crop: CropRect | null) {
  if (
    ![width, height].every((v) => Number.isInteger(v) && v > 0 && v <= 32768) ||
    width * height > 64_000_000
  )
    throw new DomainError('transform.invalidInput', { reason: 'source image limits' });
  const x = crop ? Math.min(width - 1, Math.round(crop.x * width)) : 0;
  const y = crop ? Math.min(height - 1, Math.round(crop.y * height)) : 0;
  return {
    x,
    y,
    w: crop ? Math.max(1, Math.min(width - x, Math.round(crop.w * width))) : width,
    h: crop ? Math.max(1, Math.min(height - y, Math.round(crop.h * height))) : height,
  };
}

export function imageResultName(
  name: string,
  options: Pick<ImageTransformOptions, 'width' | 'height' | 'mime'>,
): string {
  const stem = sanitizeFileName(name.replace(/\.[^.]+$/, ''), 'image');
  const extension = options.mime === 'image/jpeg' ? 'jpg' : options.mime.split('/')[1];
  return `${stem}-${options.width}x${options.height}.${extension}`;
}
