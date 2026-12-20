import {
  IMAGE_FORMATS,
  MAX_IMAGE_SOURCE_BYTES,
  imageTransformPlan,
  type ImageFormat,
  type ImageTransformOptions,
} from '@omnory/transform';
import type { ImageRequest, ImageResponse } from './image.worker';
import { ImageProcessingError, renderInDocument } from './raster';

function inWorker(blob: Blob, options: ImageTransformOptions, signal?: AbortSignal): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./image.worker.ts', import.meta.url), {
      type: 'module',
      name: 'omnory-image',
    });
    let settled = false;
    const finish = (result: Blob | Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
      worker.terminate();
      if (result instanceof Blob) resolve(result);
      else reject(result);
    };
    const abort = () => finish(new DOMException('aborted', 'AbortError'));
    const timeout = setTimeout(() => finish(new ImageProcessingError('timeout')), 30000);
    worker.onmessage = (event: MessageEvent<ImageResponse>) =>
      finish(event.data.ok ? event.data.blob : new ImageProcessingError(event.data.reason));
    worker.onerror = (event) => {
      event.preventDefault();
      finish(new ImageProcessingError('unavailable'));
    };
    worker.onmessageerror = () => finish(new ImageProcessingError('unavailable'));
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    else {
      try {
        worker.postMessage({ blob, options } satisfies ImageRequest);
      } catch {
        finish(new ImageProcessingError('unavailable'));
      }
    }
  });
}

export async function processImage(
  blob: Blob,
  options: ImageTransformOptions,
  signal?: AbortSignal,
): Promise<Blob> {
  imageTransformPlan(options);
  if (blob.size > MAX_IMAGE_SOURCE_BYTES) throw new ImageProcessingError('invalid');
  signal?.throwIfAborted();
  try {
    return await inWorker(blob, options, signal);
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof ImageProcessingError && !['decode', 'unavailable'].includes(error.reason))
      throw error;
    return renderInDocument(blob, options, signal);
  }
}

export async function supportedImageFormats(): Promise<ImageFormat[]> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  try {
    const results = await Promise.all(
      IMAGE_FORMATS.map(
        (mime) =>
          new Promise<ImageFormat | null>((resolve) =>
            canvas.toBlob((blob) => resolve(blob?.type === mime ? mime : null), mime),
          ),
      ),
    );
    return results.filter((mime): mime is ImageFormat => mime !== null);
  } finally {
    canvas.width = canvas.height = 0;
  }
}
