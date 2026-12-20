import type { AssetId } from '@omnory/domain';
import type { ImageTransformOptions } from '@omnory/transform';
import { useEffect, useState } from 'react';
import type { AppServices } from '../../app/services';
import { processImage } from './processor';
import { ImageProcessingError, type ImageFailure } from './raster';

interface Preview {
  key: string;
  blob: Blob;
  url: string;
}
export function useImagePreview(
  services: AppServices,
  assetId: AssetId,
  options: ImageTransformOptions | null,
) {
  const [attempt, setAttempt] = useState(0);
  const [source, setSource] = useState<{ id: AssetId; blob: Blob } | null>(null);
  const [failure, setFailure] = useState<{ key: string; reason: ImageFailure } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const key = `${assetId}:${JSON.stringify(options)}:${attempt}`;
  useEffect(() => {
    let alive = true;
    void services.repository
      .getAsset(assetId)
      .then((blob) => {
        if (alive && !services.signal.aborted && blob) setSource({ id: assetId, blob });
        else if (alive && !blob) setFailure({ key: assetId, reason: 'decode' });
      })
      .catch(() => {
        if (alive) setFailure({ key: assetId, reason: 'decode' });
      });
    return () => {
      alive = false;
    };
  }, [assetId, services, attempt]);

  useEffect(() => {
    if (!options || !source || source.id !== assetId) return;
    const abort = new AbortController();
    let url: string | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const stop = () => {
      if (timer) clearTimeout(timer);
      abort.abort();
      if (url) URL.revokeObjectURL(url);
      url = null;
    };
    services.signal.addEventListener('abort', stop, { once: true });
    timer = setTimeout(() => {
      void processImage(source.blob, options, abort.signal)
        .then((blob) => {
          if (abort.signal.aborted) return;
          url = URL.createObjectURL(blob);
          setPreview({ key, blob, url });
        })
        .catch((error: unknown) => {
          if (!abort.signal.aborted)
            setFailure({
              key,
              reason: error instanceof ImageProcessingError ? error.reason : 'invalid',
            });
        });
    }, 200);
    if (services.signal.aborted) stop();
    return () => {
      services.signal.removeEventListener('abort', stop);
      stop();
    };
  }, [assetId, key, options, services, source]);
  return {
    key,
    retry: () => {
      setFailure(null);
      setAttempt((value) => value + 1);
    },
    preview: preview?.key === key ? preview : null,
    error: failure?.key === key || failure?.key === assetId ? failure.reason : null,
  };
}
