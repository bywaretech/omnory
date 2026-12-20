import { tr } from '../../app/tr';
import type { ImageContent } from '@omnory/domain';
import { MAX_IMAGE_PIXELS, MAX_IMAGE_SIDE, type ImageFormat } from '@omnory/transform';
import { useT } from '../../i18n';

export interface ImageFields {
  width: string;
  height: string;
  mime: ImageFormat;
  quality: number;
  background: string;
  lockedRatio: boolean;
  useCrop: boolean;
  rotation: 0 | 90 | 180 | 270;
  flipX: boolean;
  flipY: boolean;
  brightness: number;
  contrast: number;
  grayscale: number;
}
export function initialImageFields(source: ImageContent | null): ImageFields {
  const width = Math.max(1, Math.round((source?.width ?? 1) * (source?.crop?.w ?? 1)));
  const height = Math.max(1, Math.round((source?.height ?? 1) * (source?.crop?.h ?? 1)));
  const scale = Math.min(
    1,
    MAX_IMAGE_SIDE / Math.max(width, height),
    Math.sqrt(MAX_IMAGE_PIXELS / (width * height)),
  );
  return {
    width: String(Math.max(1, Math.floor(width * scale))),
    height: String(Math.max(1, Math.floor(height * scale))),
    mime: 'image/png',
    quality: 0.9,
    background: '#ffffff',
    lockedRatio: true,
    useCrop: true,
    rotation: 0,
    flipX: false,
    flipY: false,
    brightness: 100,
    contrast: 100,
    grayscale: 0,
  };
}

export function ImageTransformFields({
  fields,
  set,
  ratio,
  formats,
  hasCrop,
  disabled,
}: {
  fields: ImageFields;
  set: (patch: Partial<ImageFields>) => void;
  ratio: number;
  formats: ImageFormat[];
  hasCrop: boolean;
  disabled: boolean;
}) {
  const t = useT();
  const changeDimension = (axis: 'width' | 'height', value: string) => {
    const number = Number(value);
    const patch: Partial<ImageFields> = { [axis]: value };
    if (fields.lockedRatio && Number.isFinite(number) && number > 0)
      patch[axis === 'width' ? 'height' : 'width'] = String(
        Math.max(1, Math.round(axis === 'width' ? number / ratio : number * ratio)),
      );
    set(patch);
  };
  return (
    <fieldset className="image-transform-fields" disabled={disabled}>
      <legend>{t('imageTransform.settings')}</legend>
      <div className="image-dimensions">
        <label className="ui-field">
          <span className="ui-label">{t('imageTransform.width')}</span>
          <input
            className="ui-input"
            type="number"
            min={1}
            max={MAX_IMAGE_SIDE}
            step={1}
            value={fields.width}
            onChange={(e) => changeDimension('width', e.target.value)}
          />
        </label>
        <label className="ui-field">
          <span className="ui-label">{t('imageTransform.height')}</span>
          <input
            className="ui-input"
            type="number"
            min={1}
            max={MAX_IMAGE_SIDE}
            step={1}
            value={fields.height}
            onChange={(e) => changeDimension('height', e.target.value)}
          />
        </label>
      </div>
      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={fields.lockedRatio}
          onChange={(e) => set({ lockedRatio: e.target.checked })}
        />
        {t('imageTransform.ratio')}
      </label>
      {hasCrop && (
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={fields.useCrop}
            onChange={(e) => set({ useCrop: e.target.checked })}
          />
          {t('imageTransform.crop')}
        </label>
      )}
      <fieldset className="image-adjustments" disabled={/Firefox\//.test(navigator.userAgent)}>
        <legend>{tr('tools.adjustments')}</legend>
        {/Firefox\//.test(navigator.userAgent) && (
          <p className="ui-hint">
            {tr('tools.theseAdjustmentsAreTemporarilyUnavailableInFirefoxYouCan')}
          </p>
        )}
        <label className="ui-field">
          <span className="ui-label">{tr('tools.rotation')}</span>
          <select
            className="ui-select"
            value={fields.rotation}
            onChange={(e) => set({ rotation: Number(e.target.value) as ImageFields['rotation'] })}
          >
            {[0, 90, 180, 270].map((n) => (
              <option key={n} value={n}>
                {n}°
              </option>
            ))}
          </select>
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={fields.flipX}
            onChange={(e) => set({ flipX: e.target.checked })}
          />{' '}
          {tr('tools.flipHorizontally')}
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={fields.flipY}
            onChange={(e) => set({ flipY: e.target.checked })}
          />{' '}
          {tr('tools.flipVertically')}
        </label>
        {(
          [
            ['brightness', 'Brilho', 200],
            ['contrast', 'Contraste', 200],
            ['grayscale', 'Preto e branco', 100],
          ] as const
        ).map(([key, label, max]) => (
          <label className="ui-field" key={key}>
            <span className="ui-label">
              {label} · {fields[key]}%
            </span>
            <input
              aria-label={label}
              type="range"
              min={0}
              max={max}
              value={fields[key]}
              onChange={(e) => set({ [key]: Number(e.target.value) })}
            />
          </label>
        ))}
      </fieldset>
      <label className="ui-field">
        <span className="ui-label">{t('imageTransform.format')}</span>
        <select
          className="ui-select"
          value={fields.mime}
          onChange={(e) => set({ mime: e.target.value as ImageFormat })}
        >
          {formats.map((mime) => (
            <option key={mime} value={mime}>
              {mime === 'image/jpeg' ? 'JPEG' : mime === 'image/webp' ? 'WebP' : 'PNG'}
            </option>
          ))}
        </select>
      </label>
      {fields.mime !== 'image/png' && (
        <label className="ui-field">
          <span className="ui-label">
            {t('imageTransform.quality')} · {Math.round(fields.quality * 100)}%
          </span>
          <input
            aria-label={t('imageTransform.quality')}
            type="range"
            min={10}
            max={100}
            step={1}
            value={Math.round(fields.quality * 100)}
            onChange={(e) => set({ quality: Number(e.target.value) / 100 })}
          />
        </label>
      )}
      {fields.mime === 'image/jpeg' && (
        <label className="ui-field">
          <span className="ui-label">{t('imageTransform.background')}</span>
          <input
            type="color"
            value={fields.background}
            onChange={(e) => set({ background: e.target.value })}
          />
        </label>
      )}
      <p className="ui-hint">
        {t('imageTransform.limits', { side: MAX_IMAGE_SIDE, pixels: MAX_IMAGE_PIXELS / 1000000 })}
      </p>
    </fieldset>
  );
}
