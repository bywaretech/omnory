import { ImageComparison } from './ImageComparison';
import type { BlockId } from '@omnory/domain';
import { imageSourceRect, imageTransformPlan, type ImageFormat } from '@omnory/transform';
import { Button, Callout, Dialog } from '@omnory/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useDoc, useServices } from '../../app/services';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { useAssetUrl } from '../blocks/useAssetUrl';
import { createImageDerivation } from './createImageDerivation';
import { ImageTransformFields, initialImageFields, type ImageFields } from './ImageTransformFields';
import { supportedImageFormats } from './processor';
import { useImagePreview } from './useImagePreview';

export default function ImageTransformDialog({ id }: { id: BlockId }) {
  const services = useServices();
  const actions = useActions();
  const t = useT();
  const block = useDoc((s) => s.blocks.get(id));
  const source = block?.content.kind === 'image' ? block.content : null;
  const sourceWidth = source?.width ?? 0;
  const sourceHeight = source?.height ?? 0;
  const { url: originalUrl } = useAssetUrl(source?.assetId ?? ('' as never));
  const [fields, setFields] = useState<ImageFields>(() => initialImageFields(source));
  const [formats, setFormats] = useState<ImageFormat[]>(['image/png', 'image/jpeg']);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const applying = useRef(false);
  const mounted = useRef(true);
  const activeSave = useRef<AbortController | null>(null);
  useEffect(() => {
    mounted.current = true;
    const stop = () => activeSave.current?.abort();
    services.signal.addEventListener('abort', stop, { once: true });
    if (services.signal.aborted) stop();
    return () => {
      mounted.current = false;
      services.signal.removeEventListener('abort', stop);
      stop();
    };
  }, [services]);
  useEffect(() => {
    let alive = true;
    void supportedImageFormats()
      .then((supported) => {
        if (alive) setFormats(supported);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  const crop = fields.useCrop ? (source?.crop ?? null) : null;
  const originalRatio = source
    ? (source.width * (crop?.w ?? 1)) / (source.height * (crop?.h ?? 1))
    : 1;
  const ratio =
    fields.rotation === 90 || fields.rotation === 270 ? 1 / originalRatio : originalRatio;
  const options = useMemo(() => {
    try {
      if (!sourceWidth || !sourceHeight) return null;
      imageSourceRect(sourceWidth, sourceHeight, crop);
      return imageTransformPlan({
        width: Number(fields.width),
        height: Number(fields.height),
        mime: fields.mime,
        quality: fields.quality,
        background: fields.background,
        crop,
        rotation: fields.rotation,
        flipX: fields.flipX,
        flipY: fields.flipY,
        brightness: fields.brightness,
        contrast: fields.contrast,
        grayscale: fields.grayscale,
      });
    } catch {
      return null;
    }
  }, [
    fields.width,
    fields.height,
    fields.mime,
    fields.quality,
    fields.background,
    fields.rotation,
    fields.flipX,
    fields.flipY,
    fields.brightness,
    fields.contrast,
    fields.grayscale,
    crop,
    sourceWidth,
    sourceHeight,
  ]);
  const preview = useImagePreview(
    services,
    source?.assetId ?? ('' as never),
    block?.deletedAt === null ? options : null,
  );
  const valid = source && block?.deletedAt === null && options && formats.includes(fields.mime);
  const close = () => {
    activeSave.current?.abort();
    useUi.getState().closeDialog();
  };
  const apply = async () => {
    if (applying.current || !valid || !preview.preview || !options) return;
    applying.current = true;
    const controller = new AbortController();
    activeSave.current = controller;
    if (services.signal.aborted) controller.abort();
    setSaving(true);
    setError(null);
    try {
      const created = await createImageDerivation(
        services,
        id,
        preview.preview.blob,
        options,
        controller.signal,
      );
      if (!mounted.current || controller.signal.aborted) return;
      useUi.getState().closeDialog();
      actions.reveal(created);
      useUi.getState().toast({
        message: t('imageTransform.created'),
        tone: 'success',
        action: { label: t('common.undo'), run: () => services.store.undo() },
      });
    } catch (failure) {
      if (mounted.current && !controller.signal.aborted) {
        setError(
          failure instanceof Error && 'code' in failure && failure.code === 'storage.quota'
            ? t('errors.quota')
            : t('imageTransform.failed'),
        );
      }
    } finally {
      applying.current = false;
      if (activeSave.current === controller) activeSave.current = null;
      if (mounted.current) setSaving(false);
    }
  };
  const set = (patch: Partial<ImageFields>) =>
    setFields((value) => {
      const next = { ...value, ...patch };
      const nextCrop = next.useCrop ? (source?.crop ?? null) : null;
      const sourceRatio = source
        ? (source.width * (nextCrop?.w ?? 1)) / (source.height * (nextCrop?.h ?? 1))
        : 1;
      const nextRatio =
        next.rotation === 90 || next.rotation === 270 ? 1 / sourceRatio : sourceRatio;
      if (patch.rotation !== undefined && value.rotation % 180 !== patch.rotation % 180) {
        next.width = value.height;
        next.height = value.width;
      }
      if (next.lockedRatio && (patch.useCrop !== undefined || patch.lockedRatio === true))
        next.height = String(Math.max(1, Math.round(Number(next.width) / nextRatio)));
      return next;
    });
  return (
    <Dialog
      open
      size="xl"
      title={t('imageTransform.title')}
      description={t('imageTransform.description')}
      onClose={close}
      footer={
        <>
          <Button onClick={close}>{t('common.cancel')}</Button>
          <Button
            variant="primary"
            disabled={!valid || !preview.preview || saving}
            onClick={() => void apply()}
          >
            {saving ? t('imageTransform.saving') : t('imageTransform.create')}
          </Button>
        </>
      }
    >
      <div className="ui-dialog-body image-transform">
        <ImageTransformFields
          fields={fields}
          set={set}
          ratio={ratio}
          formats={formats}
          hasCrop={Boolean(source?.crop)}
          disabled={saving}
        />
        <div className="image-transform-result">
          <Callout tone="info">{t('imageTransform.static')}</Callout>
          {fields.mime === 'image/jpeg' && (
            <Callout tone="warning">{t('imageTransform.jpeg')}</Callout>
          )}
          {!options && <Callout tone="danger">{t('imageTransform.invalid')}</Callout>}
          {(!source || block?.deletedAt !== null) && (
            <Callout tone="danger">{t('block.imageMissing')}</Callout>
          )}
          {error && <Callout tone="danger">{error}</Callout>}
          {preview.error && (
            <Callout tone="danger">
              {t(`imageTransform.errors.${preview.error}`)}{' '}
              <Button size="sm" onClick={preview.retry}>
                {t('common.retry')}
              </Button>
            </Callout>
          )}
          {valid && !preview.preview && !preview.error && (
            <p role="status" className="ui-hint">
              {t('imageTransform.processing')}
            </p>
          )}
          <ImageComparison
            originalUrl={originalUrl}
            crop={crop}
            ratio={originalRatio}
            output={preview.preview}
            options={options}
          />
        </div>
      </div>
    </Dialog>
  );
}
