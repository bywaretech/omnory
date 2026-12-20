import type { AssetId, CropRect } from '@omnory/domain';
import type { CSSProperties } from 'react';
import { smoothPath } from '@omnory/workspace';
import { Button } from '@omnory/ui';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Download,
  FileArchive,
  FileAudio,
  FileSpreadsheet,
  FileText,
  FileVideo,
  File as FileIcon,
  ImageOff,
  Lock,
} from 'lucide-react';
import { useMemo } from 'react';
import { useServices } from '../../app/services';
import { formatBytes, formatRelative, useT } from '../../i18n';
import type { BlockProps } from './BlockContent';
import { useAssetUrl } from './useAssetUrl';
import { useUi } from '../../state/ui';
import { ImageAnnotationOverlay } from '../images/ImageAnnotationOverlay';
import { ImageStudio } from '../images/ImageStudio';
import { isTextLikeFile } from '../capture/text-files';
import { isDocxFile } from '../docx/docx-mime';
import { isXlsxFile } from '../sheets/xlsx-parser';
import { isZipFile } from '../archive/zip';
import { InkStudio } from './InkStudio';
import { inkContentBounds } from './ink-helpers';

export function cropStyle(crop: CropRect | null): CSSProperties | undefined {
  if (!crop) return undefined;
  return {
    position: 'absolute',
    width: `${100 / crop.w}%`,
    height: `${100 / crop.h}%`,
    left: `${(-crop.x / crop.w) * 100}%`,
    top: `${(-crop.y / crop.h) * 100}%`,
    maxWidth: 'none',
    objectFit: 'fill',
  };
}

export function ImageBlock({ block, surface }: BlockProps<'image'>) {
  const t = useT();
  const { url, failed } = useAssetUrl(block.content.assetId);
  const crop = block.content.crop;
  if (surface === 'focus') return <ImageStudio block={block} />;
  const annotations = block.content.annotations ?? [];
  return (
    <div
      className="block-image"
      data-loaded={url !== null || undefined}
      data-cropped={crop ? true : undefined}
    >
      {url ? (
        <>
          <img
            src={url}
            alt={block.content.alt || block.content.name}
            draggable={false}
            decoding="async"
            style={cropStyle(crop)}
          />
          {annotations.length > 0 && <ImageAnnotationOverlay annotations={annotations} />}
        </>
      ) : failed ? (
        <div className="image-missing">
          <ImageOff size={18} aria-hidden="true" />
          {t('block.imageMissing')}
        </div>
      ) : null}
    </div>
  );
}

function fileIcon(mime: string) {
  if (mime.startsWith('audio/')) return FileAudio;
  if (mime.startsWith('video/')) return FileVideo;
  if (mime.includes('zip') || mime.includes('compressed') || mime.includes('tar'))
    return FileArchive;
  if (mime.startsWith('text/') || mime.includes('pdf') || mime.includes('document'))
    return FileText;
  return FileIcon;
}

export async function downloadAsset(
  services: ReturnType<typeof useServices>,
  assetId: Parameters<typeof services.assets.bytes>[0],
  name: string,
  mime: string,
) {
  const bytes = await services.assets.bytes(assetId);
  if (!bytes) return;
  await services.platform.saveFile({
    suggestedName: name,
    mime: mime || 'application/octet-stream',
    data: bytes,
  });
}

function FilePreview({ assetId, alt }: { assetId: AssetId; alt: string }) {
  const { url } = useAssetUrl(assetId);
  return (
    <div className="file-preview">
      {url && <img src={url} alt={alt} draggable={false} decoding="async" />}
    </div>
  );
}

function MediaPlayer({ assetId, mime, name }: { assetId: AssetId; mime: string; name: string }) {
  const { url } = useAssetUrl(assetId);
  if (!url) return null;
  return mime.startsWith('video/') ? (
    <video
      className="file-media"
      src={url}
      controls
      preload="metadata"
      aria-label={name}
      data-interactive
    />
  ) : (
    <audio
      className="file-media"
      src={url}
      controls
      preload="metadata"
      aria-label={name}
      data-interactive
    />
  );
}

export function FileBlock({ block, surface }: BlockProps<'file'>) {
  const t = useT();
  const services = useServices();
  const { content } = block;
  const Icon = fileIcon(content.mime);
  const extension = content.name.includes('.')
    ? content.name.split('.').pop()!.slice(0, 6).toUpperCase()
    : '';
  const isPdf = content.mime === 'application/pdf';
  const isDocx = !isPdf && isDocxFile(content.mime, content.name);
  const isXlsx = !isPdf && !isDocx && isXlsxFile(content.mime, content.name);
  const isZip = !isPdf && !isDocx && !isXlsx && isZipFile(content.mime, content.name);
  const office = isDocx
    ? { label: 'Word', badge: 'DOCX', Icon: FileText, open: t('docx.open') }
    : isXlsx
      ? { label: 'Excel', badge: 'XLSX', Icon: FileSpreadsheet, open: t('docx.open') }
      : isZip
        ? { label: 'ZIP', badge: 'ZIP', Icon: FileArchive, open: t('docx.open') }
        : null;
  const isReadableText = !isPdf && !office && isTextLikeFile(content.name, content.mime);
  const pageCount = content.pdf?.pages ?? (content.text ? content.text.split('\f').length : 0);
  const media = content.mime.startsWith('audio/') || content.mime.startsWith('video/');
  const hasOcr = isPdf && (Boolean(content.pdf?.ocrPages.length) || Boolean(content.text?.trim()));
  if (office) {
    const snippet = content.text?.replace(/\s+/g, ' ').trim().slice(0, 140) ?? '';
    const OfficeIcon = office.Icon;
    return (
      <div
        className="block-file-wrap block-file-pdf block-file-docx"
        data-office={office.badge.toLowerCase()}
      >
        <div className="block-file-pdf-head">
          <span className="block-file-pdf-kind">
            <OfficeIcon size={12} aria-hidden="true" /> {office.label} ·{' '}
            {formatBytes(t.locale, content.size)}
          </span>
          {surface !== 'preview' && (
            <div className="block-file-pdf-actions">
              <Button
                size="sm"
                variant="ghost"
                icon={<BookOpen size={13} aria-hidden="true" />}
                data-interactive
                onClick={() => useUi.getState().openDialog({ type: 'focus', id: block.id })}
              >
                {office.open}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<Download size={13} aria-hidden="true" />}
                data-interactive
                aria-label={t('block.download')}
                onClick={() =>
                  void downloadAsset(services, content.assetId, content.name, content.mime)
                }
              />
            </div>
          )}
        </div>
        <div className="block-body block-file block-file-pdf-body">
          <div className="file-icon file-icon-docx" aria-hidden="true">
            <OfficeIcon size={20} strokeWidth={1.6} />
            <span>{office.badge}</span>
          </div>
          <div className="file-meta">
            <strong title={content.name}>{content.name}</strong>
            <span>
              {t('cards.updated', { when: formatRelative(t.locale, block.updatedAt) })}
              {content.text === null ? ` · ${t('block.extracting')}` : ''}
            </span>
            {snippet && <p className="docx-card-snippet">{snippet}</p>}
          </div>
        </div>
      </div>
    );
  }
  if (isPdf) {
    return (
      <div className="block-file-wrap block-file-pdf">
        <div className="block-file-pdf-head">
          <span className="block-file-pdf-kind">
            <FileText size={12} aria-hidden="true" /> PDF · {formatBytes(t.locale, content.size)}
          </span>
          {surface !== 'preview' && (
            <div className="block-file-pdf-actions">
              <Button
                size="sm"
                variant="ghost"
                icon={<BookOpen size={13} aria-hidden="true" />}
                data-interactive
                onClick={() => useUi.getState().openDialog({ type: 'focus', id: block.id })}
              >
                {t('pdf.open')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<Download size={13} aria-hidden="true" />}
                data-interactive
                aria-label={t('block.download')}
                onClick={() =>
                  void downloadAsset(services, content.assetId, content.name, content.mime)
                }
              />
            </div>
          )}
        </div>
        <div className="block-body block-file block-file-pdf-body">
          {content.preview ? (
            <div className="file-preview-thumb">
              <FilePreview
                assetId={content.preview}
                alt={t('block.pdfPreview', { name: content.name })}
              />
            </div>
          ) : (
            <div className="file-icon" aria-hidden="true">
              <Icon size={20} strokeWidth={1.6} />
              <span>PDF</span>
            </div>
          )}
          <div className="file-meta">
            <strong title={content.name}>{content.name}</strong>
            <span>
              {pageCount > 0
                ? t('block.pages', { count: pageCount })
                : formatBytes(t.locale, content.size)}
              {' · '}
              {t('cards.updated', { when: formatRelative(t.locale, block.updatedAt) })}
              {content.text === null ? ` · ${t('block.extracting')}` : ''}
            </span>
            {(hasOcr || services.mode.protected) && (
              <div className="file-badges">
                {hasOcr && (
                  <span className="file-badge file-badge-ocr">
                    <Check size={10} aria-hidden="true" /> {t('pills.localOcr')}
                  </span>
                )}
                {services.mode.protected && (
                  <span className="file-badge">
                    <Lock size={10} aria-hidden="true" /> {t('pills.private')}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="block-file-wrap">
      {content.preview && (
        <FilePreview
          assetId={content.preview}
          alt={t('block.pdfPreview', { name: content.name })}
        />
      )}
      <div className="block-body block-file">
        <div className="file-icon" aria-hidden="true">
          <Icon size={20} strokeWidth={1.6} />
          {extension && <span>{extension}</span>}
        </div>
        <div className="file-meta">
          <strong title={content.name}>{content.name}</strong>
          <span>
            {formatBytes(t.locale, content.size)}
            {` · ${content.mime || 'application/octet-stream'}`}
          </span>
          {services.mode.protected && (
            <div className="file-badges">
              <span className="file-badge">
                <Lock size={10} aria-hidden="true" /> {t('pills.private')}
              </span>
            </div>
          )}
        </div>
        {surface !== 'preview' && (
          <div className="block-file-pdf-actions">
            {isReadableText && (
              <Button
                size="sm"
                variant="ghost"
                icon={<BookOpen size={13} aria-hidden="true" />}
                data-interactive
                onClick={() => useUi.getState().openDialog({ type: 'focus', id: block.id })}
              >
                {t('docx.open')}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              icon={<Download size={14} aria-hidden="true" />}
              data-interactive
              aria-label={t('block.download')}
              onClick={() =>
                void downloadAsset(services, content.assetId, content.name, content.mime)
              }
            />
          </div>
        )}
      </div>
      {media && surface !== 'preview' && (
        <MediaPlayer assetId={content.assetId} mime={content.mime} name={content.name} />
      )}
    </div>
  );
}

export function InkBlock({ block, surface }: BlockProps<'ink'>) {
  const strokes = block.content.strokes;
  const texts = block.content.texts;
  const box = useMemo(() => {
    const bounds = inkContentBounds(block.content);
    if (!bounds) return { x: 0, y: 0, w: 1, h: 1 };
    const pad = 4;
    return {
      x: bounds.x - pad,
      y: bounds.y - pad,
      w: Math.max(1, bounds.w + pad * 2),
      h: Math.max(1, bounds.h + pad * 2),
    };
  }, [block.content]);
  if (surface === 'focus') return <InkStudio block={block} />;
  return (
    <svg
      className="block-ink"
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      {strokes.map((stroke, i) => (
        <path
          key={i}
          d={smoothPath(stroke.points)}
          strokeWidth={stroke.width}
          data-color={stroke.color}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {texts?.map((label) => (
        <text key={label.id} className="ink-text" data-color={label.color} fontSize={label.size}>
          {label.text.split('\n').map((line, i) => (
            <tspan key={i} x={label.x} y={label.y + i * label.size * 1.25}>
              {line || ' '}
            </tspan>
          ))}
        </text>
      ))}
    </svg>
  );
}

export function UnknownBlock({ block, surface }: BlockProps<'unknown'>) {
  const t = useT();
  const services = useServices();
  return (
    <div className="block-body block-unknown">
      <div className="unknown-head">
        <AlertTriangle size={15} aria-hidden="true" />
        <strong>{t('block.unreadable')}</strong>
        <code>{block.content.originalKind}</code>
      </div>
      <p>{t('block.unreadableHint')}</p>
      {surface !== 'preview' && (
        <Button
          size="sm"
          icon={<Download size={14} aria-hidden="true" />}
          data-interactive
          onClick={() =>
            void services.platform.saveFile({
              suggestedName: `omnory-${block.id}.json`,
              mime: 'application/json',
              data: new TextEncoder().encode(block.content.raw),
            })
          }
        >
          JSON
        </Button>
      )}
    </div>
  );
}
