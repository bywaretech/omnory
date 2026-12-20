/// <reference lib="webworker" />
import type { ImageTransformOptions } from '@omnory/transform';
import { ImageProcessingError, renderOffscreen, type ImageFailure } from './raster';

export interface ImageRequest {
  blob: Blob;
  options: ImageTransformOptions;
}
export type ImageResponse = { ok: true; blob: Blob } | { ok: false; reason: ImageFailure };
const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = async (event: MessageEvent<ImageRequest>) => {
  let result: ImageResponse;
  try {
    result = { ok: true, blob: await renderOffscreen(event.data.blob, event.data.options) };
  } catch (error) {
    result = {
      ok: false,
      reason: error instanceof ImageProcessingError ? error.reason : 'invalid',
    };
  }
  scope.postMessage(result);
};
