import { imageSourceRect, imageTransformPlan, type ImageTransformOptions } from '@omnory/transform';

export type ImageFailure =
  'decode' | 'encode' | 'unsupported' | 'unavailable' | 'invalid' | 'timeout';
export class ImageProcessingError extends Error {
  constructor(readonly reason: ImageFailure) {
    super(reason);
  }
}

function paint(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  source: CanvasImageSource,
  width: number,
  height: number,
  options: ImageTransformOptions,
) {
  const rect = imageSourceRect(width, height, options.crop);
  if (options.mime === 'image/jpeg') {
    context.fillStyle = options.background;
    context.fillRect(0, 0, options.width, options.height);
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.save();
  context.translate(options.width / 2, options.height / 2);
  context.rotate(((options.rotation ?? 0) * Math.PI) / 180);
  context.scale(options.flipX ? -1 : 1, options.flipY ? -1 : 1);
  const rotated = options.rotation === 90 || options.rotation === 270;
  const w = rotated ? options.height : options.width,
    h = rotated ? options.width : options.height;
  context.drawImage(source, rect.x, rect.y, rect.w, rect.h, -w / 2, -h / 2, w, h);
  context.restore();
  const brightness = (options.brightness ?? 100) / 100;
  const contrast = (options.contrast ?? 100) / 100;
  const gray = (options.grayscale ?? 0) / 100;
  if (brightness !== 1 || contrast !== 1 || gray !== 0) {
    const image = context.getImageData(0, 0, options.width, options.height);
    const pixels = image.data;
    for (let i = 0; i < pixels.length; i += 4) {
      const r = (pixels[i]! * brightness - 128) * contrast + 128;
      const g = (pixels[i + 1]! * brightness - 128) * contrast + 128;
      const b = (pixels[i + 2]! * brightness - 128) * contrast + 128;
      const luminance = r * 0.2126 + g * 0.7152 + b * 0.0722;
      pixels[i] = r * (1 - gray) + luminance * gray;
      pixels[i + 1] = g * (1 - gray) + luminance * gray;
      pixels[i + 2] = b * (1 - gray) + luminance * gray;
    }
    context.putImageData(image, 0, 0);
  }
}

export async function renderOffscreen(blob: Blob, raw: ImageTransformOptions): Promise<Blob> {
  const options = imageTransformPlan(raw);
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap !== 'function')
    throw new ImageProcessingError('unavailable');
  const bitmap = await createImageBitmap(blob).catch(() => {
    throw new ImageProcessingError('decode');
  });
  let canvas: OffscreenCanvas | null = null;
  try {
    canvas = new OffscreenCanvas(options.width, options.height);
    const context = canvas.getContext('2d');
    if (!context) throw new ImageProcessingError('unavailable');
    paint(context, bitmap, bitmap.width, bitmap.height, options);
    const result = await canvas
      .convertToBlob({ type: options.mime, quality: options.quality })
      .catch(() => {
        throw new ImageProcessingError('encode');
      });
    if (result.type !== options.mime) throw new ImageProcessingError('unsupported');
    return result;
  } finally {
    bitmap.close();
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

export async function renderInDocument(
  blob: Blob,
  raw: ImageTransformOptions,
  signal?: AbortSignal,
): Promise<Blob> {
  const options = imageTransformPlan(raw);
  signal?.throwIfAborted();
  const url = URL.createObjectURL(blob);
  const image = new Image();
  const canvas = document.createElement('canvas');
  try {
    image.src = url;
    await image.decode().catch(() => {
      throw new ImageProcessingError('decode');
    });
    signal?.throwIfAborted();
    canvas.width = options.width;
    canvas.height = options.height;
    const context = canvas.getContext('2d');
    if (!context) throw new ImageProcessingError('unavailable');
    paint(context, image, image.naturalWidth, image.naturalHeight, options);
    const result = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, options.mime, options.quality),
    );
    signal?.throwIfAborted();
    if (!result) throw new ImageProcessingError('encode');
    if (result.type !== options.mime) throw new ImageProcessingError('unsupported');
    return result;
  } finally {
    image.removeAttribute('src');
    URL.revokeObjectURL(url);
    canvas.width = 0;
    canvas.height = 0;
  }
}
