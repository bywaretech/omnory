import type { CropRect } from '@omnory/domain';
import type { ImageTransformOptions } from '@omnory/transform';
import { formatBytes, useT } from '../../i18n';
import { cropStyle } from '../blocks/MediaBlocks';

export function ImageComparison({
  originalUrl,
  crop,
  ratio,
  output,
  options,
}: {
  originalUrl: string | null;
  crop: CropRect | null;
  ratio: number;
  output: { blob: Blob; url: string } | null;
  options: ImageTransformOptions | null;
}) {
  const t = useT();
  const resultRatio = options ? options.width / options.height : ratio;
  return (
    <div className="image-comparison">
      <section>
        <h3>{t('transform.before')}</h3>
        <div
          className="image-transform-frame"
          style={{ aspectRatio: ratio, maxWidth: 280 * ratio }}
        >
          {originalUrl && (
            <img src={originalUrl} alt={t('imageTransform.original')} style={cropStyle(crop)} />
          )}
        </div>
      </section>
      <section>
        <h3>{t('transform.after')}</h3>
        <div
          className="image-transform-frame"
          style={{ aspectRatio: resultRatio, maxWidth: 280 * resultRatio }}
        >
          {output && <img src={output.url} alt={t('imageTransform.preview')} />}
        </div>
        <p className="ui-hint" aria-live="polite">
          {output && options
            ? `${options.width} × ${options.height} px · ${formatBytes(t.locale, output.blob.size)}`
            : '—'}
        </p>
      </section>
    </div>
  );
}
