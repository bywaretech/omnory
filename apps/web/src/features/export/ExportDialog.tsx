import { livePlacements } from '@omnory/application';
import { type Block, type BlockId, contentTitle } from '@omnory/domain';
import {
  type Delimiter,
  type ExportContext,
  type ExportFormat,
  type ExportItem,
  type ExportOrder,
  type ExportResult,
  type ExportWarning,
  exportCsv,
  exportDocx,
  exportJson,
  exportMarkdown,
  exportPdf,
  exportTxt,
  referenceWarnings,
  exportZip,
  orderItems,
  sanitizeFileName,
  sceneToSvg,
} from '@omnory/transform';
import { Button, Callout, Dialog, IconButton, Progress, Segmented, Switch } from '@omnory/ui';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  FileArchive,
  FileCode2,
  FileImage,
  FileJson,
  FileSpreadsheet,
  FileText,
  FileType2,
  Shapes,
} from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useServices } from '../../app/services';
import { errorText, tr } from '../../app/tr';
import { type MessageKey, useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { KindIcon } from '../blocks/KindIcon';
import { composeScene, renderPng } from './visual';

const FORMATS: { id: ExportFormat; icon: ReactNode }[] = [
  { id: 'pdf', icon: <FileType2 size={18} /> },
  { id: 'docx', icon: <FileText size={18} /> },
  { id: 'md', icon: <FileCode2 size={18} /> },
  { id: 'txt', icon: <FileText size={18} /> },
  { id: 'png', icon: <FileImage size={18} /> },
  { id: 'svg', icon: <Shapes size={18} /> },
  { id: 'json', icon: <FileJson size={18} /> },
  { id: 'csv', icon: <FileSpreadsheet size={18} /> },
  { id: 'zip', icon: <FileArchive size={18} /> },
];

const SEPARATORS = { blank: '\n\n', line: '\n', rule: '\n\n---\n\n' } as const;

function warningText(warning: ExportWarning): string {
  const key = `export.warnings.${warning.code}` as MessageKey;
  if (warning.code === 'imageOmitted') return tr(key, { name: warning.name });
  if ('count' in warning) return tr(key, { count: warning.count });
  return tr(key);
}

export default function ExportDialog({
  ids,
  selectionText,
}: {
  ids: BlockId[];
  selectionText?: string;
}) {
  const t = useT();
  const services = useServices();
  const close = () => useUi.getState().closeDialog();
  const state = services.store.getState();
  const blocks = useMemo<Block[]>(() => {
    const source = ids.length > 0 ? ids : livePlacements(state).map((p) => p.id);
    return source
      .map((id) => state.blocks.get(id))
      .filter((b): b is Block => Boolean(b && b.deletedAt === null));
  }, [ids, state]);
  const scopeSelection = Boolean(selectionText) && blocks.length === 1;

  const [format, setFormat] = useState<ExportFormat>(
    scopeSelection
      ? 'txt'
      : blocks.some((b) => b.content.kind === 'table') && blocks.length === 1
        ? 'csv'
        : 'pdf',
  );
  const [order, setOrder] = useState<ExportOrder>('visual');
  const [manual, setManual] = useState<BlockId[]>(() => blocks.map((b) => b.id));
  const [separator, setSeparator] = useState<keyof typeof SEPARATORS>('blank');
  const [jsonMode, setJsonMode] = useState<'product' | 'payload'>('product');
  const [delimiter, setDelimiter] = useState<Delimiter>(',');
  const [guard, setGuard] = useState(true);
  const [scale, setScale] = useState<'1' | '2'>('2');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const defaultName = useMemo(() => {
    const base = scopeSelection
      ? selectionText!.split('\n')[0]!.slice(0, 40)
      : blocks.length === 1
        ? contentTitle(blocks[0]!.content).slice(0, 60)
        : services.settings.spaceName || 'omnory';
    return sanitizeFileName(base || 'omnory', 'omnory');
  }, [blocks, scopeSelection, selectionText, services.settings.spaceName]);
  const [name, setName] = useState(defaultName);
  const [phase, setPhase] = useState<'idle' | 'running' | 'review'>('idle');
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [preview, setPreview] = useState<
    { kind: 'text'; text: string } | { kind: 'svg'; url: string } | null
  >(null);
  const controller = useRef<AbortController | null>(null);

  const items = useMemo<ExportItem[]>(() => {
    const base = blocks.map<ExportItem>((block) => {
      const content = block.content;
      const media = content.kind === 'image' || content.kind === 'file' ? content : null;
      return {
        block,
        placement: state.placements.get(block.id) ?? null,
        selectionText: scopeSelection ? selectionText : undefined,
        asset: media
          ? {
              meta: {
                id: media.assetId,
                sha256: media.kind === 'file' ? media.sha256 : '0'.repeat(64),
                size: media.kind === 'file' ? media.size : 0,
                mime: media.mime,
                name: media.name,
                createdAt: block.createdAt,
              },
              load: async () => (await services.assets.bytes(media.assetId)) ?? new Uint8Array(),
              loadRaster: () =>
                services.assets.raster(
                  media.assetId,
                  2400,
                  media.kind === 'image' ? media.crop : null,
                ),
            }
          : null,
      };
    });
    return orderItems(base, order, manual);
  }, [blocks, state, order, manual, scopeSelection, selectionText, services]);

  const context = (signal?: AbortSignal): ExportContext => ({
    items,
    connectors: [...state.connectors.values()],
    separator: SEPARATORS[separator],
    signal,
    onProgress: (fraction) => setProgress(fraction),
  });

  useEffect(() => {
    setResult(null);
    setPhase('idle');
    let alive = true;
    let url: string | null = null;
    const ctx = context();
    if (format === 'txt')
      setPreview({
        kind: 'text',
        text: new TextDecoder().decode(exportTxt(ctx).data).slice(0, 6000),
      });
    else if (format === 'md')
      setPreview({
        kind: 'text',
        text: new TextDecoder().decode(exportMarkdown(ctx).data).slice(0, 6000),
      });
    else if (format === 'json')
      setPreview({
        kind: 'text',
        text: new TextDecoder().decode(exportJson(ctx, jsonMode).data).slice(0, 6000),
      });
    else if (format === 'csv')
      setPreview({
        kind: 'text',
        text: new TextDecoder().decode(exportCsv(ctx, delimiter, guard).data).slice(0, 6000),
      });
    else if (format === 'png' || format === 'svg') {
      setPreview(null);
      void composeScene(items, ctx.connectors, theme).then((scene) => {
        if (!alive) return;
        url = URL.createObjectURL(
          new Blob([sceneToSvg(scene, () => null)], { type: 'image/svg+xml' }),
        );
        setPreview({ kind: 'svg', url });
      });
    } else setPreview(null);
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [format, items, separator, jsonMode, delimiter, guard, theme]);

  const generate = async (signal: AbortSignal): Promise<ExportResult> => {
    const ctx = context(signal);
    switch (format) {
      case 'txt':
        return exportTxt(ctx);
      case 'md':
        return exportMarkdown(ctx);
      case 'json':
        return exportJson(ctx, jsonMode);
      case 'csv':
        return exportCsv(ctx, delimiter, guard);
      case 'pdf':
        return exportPdf(ctx, name);
      case 'docx':
        return exportDocx(ctx, name);
      case 'zip':
        return exportZip(ctx);
      case 'svg': {
        const scene = await composeScene(items, ctx.connectors, theme);
        const urls = new Map<string, string | null>();
        for (const p of scene.primitives)
          if (p.type === 'image' && !urls.has(p.assetId))
            urls.set(p.assetId, await services.assets.dataUrl(p.assetId as never, p.crop));
        return {
          data: new TextEncoder().encode(sceneToSvg(scene, (id) => urls.get(id) ?? null)),
          mime: 'image/svg+xml',
          extension: 'svg',
          warnings: referenceWarnings(ctx),
        };
      }
      case 'png': {
        const scene = await composeScene(items, ctx.connectors, theme);
        return {
          data: await renderPng(scene, services.assets, Number(scale), signal),
          mime: 'image/png',
          extension: 'png',
          warnings: [{ code: 'visualRaster' }, ...referenceWarnings(ctx)],
        };
      }
    }
  };

  const save = async (output: ExportResult) => {
    const fileName = `${sanitizeFileName(name, 'omnory')}.${output.extension}`;
    const outcome = await services.platform.saveFile({
      suggestedName: fileName,
      mime: output.mime,
      data: output.data,
    });
    close();
    useUi
      .getState()
      .toast(
        outcome === 'saved'
          ? { message: tr('export.saved', { name: fileName }), tone: 'success' }
          : { message: tr('export.cancelled') },
      );
  };

  const run = async () => {
    const abort = new AbortController();
    controller.current = abort;
    setPhase('running');
    setProgress(null);
    try {
      const output = await generate(abort.signal);
      if (abort.signal.aborted) throw new DOMException('aborted', 'AbortError');
      const significant = output.warnings.filter(
        (w) => w.code !== 'formulaGuard' && w.code !== 'visualRaster',
      );
      if (significant.length > 0) {
        setResult(output);
        setPhase('review');
        return;
      }
      await save(output);
    } catch (error) {
      setPhase('idle');
      if ((error as DOMException).name === 'AbortError')
        useUi.getState().toast({ message: tr('export.cancelled') });
      else
        useUi.getState().toast({
          message: errorText(error),
          tone: 'danger',
        });
    } finally {
      controller.current = null;
    }
  };

  const move = (index: number, delta: number) => {
    const next = [...items.map((i) => i.block.id)];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item!);
    setManual(next);
    setOrder('manual');
  };

  const footer = (
    <>
      {phase === 'running' ? (
        <>
          <div className="export-progress">
            <Progress value={progress} label={t('export.running')} />
          </div>
          <Button onClick={() => controller.current?.abort()}>{t('export.cancel')}</Button>
        </>
      ) : phase === 'review' && result ? (
        <>
          <Button onClick={() => setPhase('idle')}>{t('common.back')}</Button>
          <Button variant="primary" onClick={() => void save(result)}>
            {t('export.saveAnyway')}
          </Button>
        </>
      ) : (
        <>
          <Button onClick={close}>{t('common.cancel')}</Button>
          <Button
            variant="primary"
            disabled={items.length === 0 || name.trim() === ''}
            onClick={() => void run()}
          >
            {t('export.run')}
          </Button>
        </>
      )}
    </>
  );

  return (
    <Dialog
      open
      onClose={() => (phase === 'running' ? controller.current?.abort() : close())}
      title={t('export.title')}
      description={
        scopeSelection
          ? t('export.scopeSelection')
          : ids.length === 0
            ? `${t('export.wholeSpace')} · ${t('export.scope', { count: items.length })}`
            : t('export.scope', { count: items.length })
      }
      size="lg"
      footer={footer}
    >
      <div className="ui-dialog-body export-body">
        <div className="export-options">
          <fieldset className="format-grid">
            <legend className="ui-label">{t('export.format')}</legend>
            {FORMATS.map((f) => (
              <label
                key={f.id}
                className="format-option"
                data-checked={format === f.id || undefined}
              >
                <input
                  type="radio"
                  name="format"
                  value={f.id}
                  checked={format === f.id}
                  onChange={() => setFormat(f.id)}
                />
                {f.icon}
                <span>
                  <strong>{t(`export.formats.${f.id}`)}</strong>
                  <small>{t(`export.formatHints.${f.id}`)}</small>
                </span>
              </label>
            ))}
          </fieldset>

          {!scopeSelection && items.length > 1 && (
            <div className="ui-field">
              <span className="ui-label">{t('export.order')}</span>
              <Segmented<ExportOrder>
                label={t('export.order')}
                value={order}
                onChange={(v) => {
                  if (v === 'manual') setManual(items.map((i) => i.block.id));
                  setOrder(v);
                }}
                options={[
                  { value: 'visual', label: t('export.orders.visual') },
                  { value: 'selection', label: t('export.orders.selection') },
                  { value: 'manual', label: t('export.orders.manual') },
                ]}
              />
              <ol className="order-list">
                {items.slice(0, 50).map((item, i) => (
                  <li key={item.block.id}>
                    <KindIcon kind={item.block.content.kind} size={13} />
                    <span>
                      {contentTitle(item.block.content) || t(`kinds.${item.block.content.kind}`)}
                    </span>
                    <IconButton
                      label={t('export.moveUp')}
                      icon={<ArrowUp size={12} />}
                      size="sm"
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                    />
                    <IconButton
                      label={t('export.moveDown')}
                      icon={<ArrowDown size={12} />}
                      size="sm"
                      disabled={i === items.length - 1}
                      onClick={() => move(i, 1)}
                    />
                  </li>
                ))}
              </ol>
            </div>
          )}

          {(format === 'txt' || format === 'md') && items.length > 1 && (
            <label className="ui-field">
              <span className="ui-label">{t('export.separator')}</span>
              <select
                className="ui-select"
                value={separator}
                onChange={(e) => setSeparator(e.target.value as keyof typeof SEPARATORS)}
              >
                {(Object.keys(SEPARATORS) as (keyof typeof SEPARATORS)[]).map((k) => (
                  <option key={k} value={k}>
                    {t(`export.separators.${k}`)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {format === 'json' && (
            <div className="ui-field">
              <span className="ui-label">{t('export.jsonMode')}</span>
              <Segmented
                label={t('export.jsonMode')}
                value={jsonMode}
                onChange={setJsonMode}
                options={[
                  { value: 'product', label: t('export.jsonModes.product') },
                  { value: 'payload', label: t('export.jsonModes.payload') },
                ]}
              />
            </div>
          )}
          {format === 'csv' && (
            <>
              <div className="ui-field">
                <span className="ui-label">{t('export.delimiter')}</span>
                <Segmented<Delimiter>
                  label={t('export.delimiter')}
                  value={delimiter}
                  onChange={setDelimiter}
                  options={[
                    { value: ',', label: t('export.delimiters.comma') },
                    { value: ';', label: t('export.delimiters.semicolon') },
                    { value: '\t', label: t('export.delimiters.tab') },
                  ]}
                />
              </div>
              <div className="inspector-switch">
                <span>{t('export.guard')}</span>
                <Switch label={t('export.guard')} checked={guard} onChange={setGuard} />
              </div>
            </>
          )}
          {(format === 'png' || format === 'svg') && (
            <div className="export-row">
              <div className="ui-field">
                <span className="ui-label">{t('export.theme')}</span>
                <Segmented
                  label={t('export.theme')}
                  value={theme}
                  onChange={setTheme}
                  options={[
                    { value: 'light', label: t('export.themes.light') },
                    { value: 'dark', label: t('export.themes.dark') },
                  ]}
                />
              </div>
              {format === 'png' && (
                <div className="ui-field">
                  <span className="ui-label">{t('export.scale')}</span>
                  <Segmented
                    label={t('export.scale')}
                    value={scale}
                    onChange={setScale}
                    options={[
                      { value: '1', label: '1×' },
                      { value: '2', label: '2×' },
                    ]}
                  />
                </div>
              )}
            </div>
          )}
          <label className="ui-field">
            <span className="ui-label">{t('export.filename')}</span>
            <div className="filename-field">
              <input
                className="ui-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={120}
              />
              <span>.{format === 'csv' && delimiter === '\t' ? 'tsv' : format}</span>
            </div>
          </label>
        </div>

        <div className="export-preview" aria-label={t('export.preview')}>
          {phase === 'review' && result ? (
            <div className="export-review">
              <h3>
                <AlertTriangle size={15} aria-hidden="true" /> {t('export.review')}
              </h3>
              {result.warnings.map((w, i) => (
                <Callout key={i} tone="warning">
                  {warningText(w)}
                </Callout>
              ))}
            </div>
          ) : preview?.kind === 'text' ? (
            <pre className="export-text-preview" tabIndex={0}>
              {preview.text || '—'}
            </pre>
          ) : preview?.kind === 'svg' ? (
            <div className="export-visual-preview">
              <img src={preview.url} alt={t('export.preview')} />
            </div>
          ) : (
            <div className="export-summary">
              <span className="ui-label">{t('export.preview')}</span>
              <ol>
                {items.slice(0, 30).map((item) => (
                  <li key={item.block.id}>
                    <KindIcon kind={item.block.content.kind} size={13} />
                    {contentTitle(item.block.content) || t(`kinds.${item.block.content.kind}`)}
                  </li>
                ))}
              </ol>
            </div>
          )}
          {format === 'csv' && guard && phase !== 'review' && (
            <p className="ui-hint">{t('export.warnings.formulaGuard')}</p>
          )}
          {format === 'png' && phase !== 'review' && (
            <p className="ui-hint">{t('export.warnings.visualRaster')}</p>
          )}
          {format === 'csv' && !items.some((i) => i.block.content.kind === 'table') && (
            <Callout tone="warning">{t('export.warnings.noTables')}</Callout>
          )}
        </div>
      </div>
    </Dialog>
  );
}
