import type { Block, ImageAnnotation, ImageAnnotationKind, ImageContent } from '@omnory/domain';
import { Button, Switch } from '@omnory/ui';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Copy,
  Crop,
  Eye,
  EyeOff,
  Grid2x2,
  Highlighter,
  History,
  ImageDown,
  Layers,
  Lock,
  MousePointer2,
  Pencil,
  Redo2,
  RotateCcw,
  ScanText,
  Square,
  Trash2,
  Type,
  Undo2,
  ImageOff,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useServices } from '../../app/services';
import { formatRelative, useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { cropStyle } from '../blocks/MediaBlocks';
import { useAssetUrl } from '../blocks/useAssetUrl';
import { useOcrStatus } from '../ocr/useOcrStatus';
import {
  ANNOTATION_COLORS,
  annotationSummary,
  type AnnotationStyle,
  type AnnotationTool,
  DEFAULT_ANNOTATION_STYLE,
  renderAnnotationsToCanvas,
} from './annotations';
import { ImageAnnotationOverlay } from './ImageAnnotationOverlay';

type StudioTab = 'style' | 'layers' | 'history' | 'ocr';

interface HistoryEntry {
  id: string;
  label: string;
  at: number;
  snapshot: ImageAnnotation[];
}

export function ImageStudio({ block }: { block: Block & { content: ImageContent } }) {
  const t = useT();
  const services = useServices();
  const actions = useActions();
  const ocrStatus = useOcrStatus();
  const { url, failed } = useAssetUrl(block.content.assetId);
  const initialTool = useUi((s) =>
    s.dialog?.type === 'focus' ? (s.dialog.initialTool as AnnotationTool | undefined) : undefined,
  );
  const imgRef = useRef<HTMLImageElement>(null);

  const [tool, setTool] = useState<AnnotationTool>(initialTool ?? 'highlight');
  const [tab, setTab] = useState<StudioTab>(initialTool === 'ocr' ? 'ocr' : 'style');
  const [style, setStyle] = useState<AnnotationStyle>(DEFAULT_ANNOTATION_STYLE);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [savingCopy, setSavingCopy] = useState(false);
  const [regionOcrBusy, setRegionOcrBusy] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>(() => [
    {
      id: 'initial',
      label: t('studio.history.initial'),
      at: Date.now(),
      snapshot: [...(block.content.annotations ?? [])],
    },
  ]);

  const annotations = block.content.annotations ?? [];
  const selected = annotations.find((a) => a.id === selectedId) ?? null;
  const locked = block.locked;

  const kindLabel = (kind: ImageAnnotationKind) => t(`studio.kinds.${kind}`);

  const toolItems: { id: AnnotationTool; label: string; icon: React.ReactNode }[] = [
    {
      id: 'select',
      label: t('studio.tools.select'),
      icon: <MousePointer2 size={15} aria-hidden="true" />,
    },
    {
      id: 'arrow',
      label: t('studio.tools.arrow'),
      icon: <ArrowUpRight size={15} aria-hidden="true" />,
    },
    {
      id: 'highlight',
      label: t('studio.tools.highlight'),
      icon: <Highlighter size={15} aria-hidden="true" />,
    },
    { id: 'text', label: t('studio.tools.text'), icon: <Type size={15} aria-hidden="true" /> },
    { id: 'blur', label: t('studio.tools.blur'), icon: <Grid2x2 size={15} aria-hidden="true" /> },
    { id: 'shape', label: t('studio.tools.shape'), icon: <Square size={15} aria-hidden="true" /> },
    { id: 'ocr', label: t('studio.tools.ocr'), icon: <ScanText size={15} aria-hidden="true" /> },
  ];

  const pushHistory = (label: string, snapshot: ImageAnnotation[]) => {
    setHistory((prev) => [
      { id: `${Date.now()}-${prev.length}`, label, at: Date.now(), snapshot: [...snapshot] },
      ...prev.slice(0, 29),
    ]);
  };

  const commitAnnotations = (next: ImageAnnotation[], historyLabel?: string) => {
    if (locked) return;
    actions.updateContent(
      block.id,
      { ...block.content, annotations: next.length ? next : undefined },
      `img-ann:${block.id}`,
    );
    if (historyLabel) pushHistory(historyLabel, next);
  };

  const addAnnotation = (ann: ImageAnnotation) => {
    const next = [...annotations, ann];
    commitAnnotations(next, t('studio.history.added', { kind: kindLabel(ann.kind) }));
    setSelectedId(ann.id);
  };

  const updateAnnotation = (id: string, patch: Partial<ImageAnnotation>, recordLabel?: string) => {
    const next = annotations.map((a) => (a.id === id ? { ...a, ...patch } : a));
    commitAnnotations(next, recordLabel);
  };

  const removeAnnotation = (id: string) => {
    const next = annotations.filter((a) => a.id !== id);
    commitAnnotations(next, t('studio.history.removed'));
    if (selectedId === id) setSelectedId(null);
  };

  const moveLayer = (id: string, direction: -1 | 1) => {
    const idx = annotations.findIndex((a) => a.id === id);
    const target = idx + direction;
    if (idx < 0 || target < 0 || target >= annotations.length) return;
    const next = [...annotations];
    [next[idx], next[target]] = [next[target]!, next[idx]!];
    commitAnnotations(next);
  };

  const updateStyle = (patch: Partial<AnnotationStyle>) => {
    setStyle((prev) => ({ ...prev, ...patch }));
    if (selected) {
      updateAnnotation(
        selected.id,
        patch,
        t('studio.history.updated', { kind: kindLabel(selected.kind) }),
      );
    }
  };

  const runRegionOcr = async (ann: ImageAnnotation) => {
    const img = imgRef.current;
    if (!img || !img.naturalWidth || !img.naturalHeight || !services.ocr) return;
    setTab('ocr');
    setRegionOcrBusy(true);
    try {
      const sx = Math.max(0, Math.floor(ann.x * img.naturalWidth));
      const sy = Math.max(0, Math.floor(ann.y * img.naturalHeight));
      const sw = Math.max(8, Math.ceil((ann.w ?? 0.2) * img.naturalWidth));
      const sh = Math.max(8, Math.ceil((ann.h ?? 0.2) * img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = sw;
      canvas.height = sh;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) return;
      const text = await services.ocr.recognizeRegion(blob);
      const latest = services.store.getState().blocks.get(block.id);
      if (latest?.content.kind !== 'image') return;
      const current = latest.content.annotations ?? [];
      const next = current.map((item) =>
        item.id === ann.id
          ? {
              ...item,
              ocrText: text,
              label: text ? `${kindLabel('ocr')} — ${text.slice(0, 28)}` : item.label,
            }
          : item,
      );
      actions.updateContent(
        block.id,
        { ...latest.content, annotations: next },
        `img-ann:${block.id}`,
      );
      pushHistory(t('studio.history.ocrExtracted'), next);
      if (text) useUi.getState().toast({ message: t('studio.ocr.regionReady'), tone: 'success' });
    } catch {
      // OCR worker unavailable
    } finally {
      setRegionOcrBusy(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (locked) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        removeAnnotation(selectedId);
      } else if (e.key === 'Escape' && tool !== 'select') {
        e.stopPropagation();
        setTool('select');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, tool, locked, annotations]);

  const activeColor = selected?.color ?? style.color;
  const activeOpacity = selected?.opacity ?? style.opacity;
  const activeThickness = selected?.thickness ?? style.thickness;
  const activeFill = selected?.fill ?? style.fill;
  const activeRounded = selected?.rounded ?? style.rounded;
  const activeShadow = selected?.shadow ?? style.shadow;
  const activeCurved = selected?.curved ?? style.curved;
  const activeShape = selected?.shape ?? style.shape;

  const saveAnnotatedCopy = async () => {
    const img = imgRef.current;
    if (!img || !img.naturalWidth || !img.naturalHeight || savingCopy) return;
    setSavingCopy(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      renderAnnotationsToCanvas(ctx, img, annotations, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) return;
      const base = block.content.name.replace(/\.[^.]+$/, '');
      await actions.importFiles([new File([blob], `${base}-anotada.png`, { type: 'image/png' })]);
      useUi.getState().toast({ message: t('studio.copyCreated'), tone: 'success' });
    } finally {
      setSavingCopy(false);
    }
  };

  const renderFlattened = async (): Promise<Blob | null> => {
    const img = imgRef.current;
    if (!img || !img.naturalWidth || !img.naturalHeight) return null;
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    renderAnnotationsToCanvas(ctx, img, annotations, canvas.width, canvas.height);
    return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  };

  const flattenInPlace = async () => {
    if (savingCopy || locked || annotations.length === 0) return;
    setSavingCopy(true);
    try {
      const blob = await renderFlattened();
      if (!blob) return;
      const base = block.content.name.replace(/\.[^.]+$/, '');
      const imported = await services.assets.importFile(
        new File([blob], `${base}.png`, { type: 'image/png' }),
      );
      if (imported.kind !== 'image') return;
      const latest = services.store.getState().blocks.get(block.id);
      if (!latest || latest.content.kind !== 'image') return;
      actions.updateContent(block.id, {
        ...latest.content,
        assetId: imported.assetId,
        mime: imported.mime,
        width: imported.width,
        height: imported.height,
        annotations: [],
      });
      setSelectedId(null);
      useUi.getState().toast({
        message: t('daily.image.flattened'),
        tone: 'success',
        action: { label: t('common.undo'), run: () => actions.undo() },
      });
    } finally {
      setSavingCopy(false);
    }
  };

  const [zoom, setZoom] = useState(1);
  const [baseSize, setBaseSize] = useState<{ w: number; h: number } | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const clampZoom = (z: number) => Math.min(6, Math.max(0.5, Math.round(z * 100) / 100));
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const measure = () => setBaseSize({ w: el.offsetWidth, h: el.offsetHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [url]);
  const [stage, setStage] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const box = entry?.contentRect;
      if (box) setStage({ w: box.width, h: box.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const crop = block.content.crop;
  const croppedSize = useMemo(() => {
    if (!crop || !stage || !block.content.width || !block.content.height) return null;
    const w = block.content.width * crop.w;
    const h = block.content.height * crop.h;
    const scale = Math.min(1, Math.min(820, stage.w) / w, Math.min(560, stage.h) / h);
    return {
      width: Math.max(1, Math.floor(w * scale)),
      height: Math.max(1, Math.floor(h * scale)),
    };
  }, [crop, stage, block.content.width, block.content.height]);
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom((z) => clampZoom(z * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.01)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const ocrBusy = ocrStatus.current === block.id;
  const ocrText = block.content.ocr;
  const activeOcrRegion =
    selected?.kind === 'ocr'
      ? selected
      : ([...annotations].reverse().find((a) => a.kind === 'ocr') ?? null);

  return (
    <div className="img-studio">
      <div className="img-studio-stage">
        <div className="img-studio-pills">
          <span className="img-studio-pill">
            {t('studio.headerBadge')}
            {annotations.length > 0 && ` (${annotations.length})`}
          </span>
          <span className="img-studio-pill">
            <Lock size={11} aria-hidden="true" /> {t('studio.privateBadge')}
          </span>
        </div>

        <div
          className="img-studio-viewport"
          ref={viewportRef}
          data-zoomed={zoom !== 1 || undefined}
        >
          <div
            className="img-zoom-box"
            style={
              zoom !== 1 && baseSize
                ? { width: baseSize.w * zoom, height: baseSize.h * zoom }
                : undefined
            }
          >
            <div
              ref={canvasRef}
              className="img-studio-canvas"
              data-cropped={block.content.crop ? true : undefined}
              style={{
                ...(croppedSize ?? {}),
                ...(zoom !== 1 ? { transform: `scale(${zoom})`, transformOrigin: '0 0' } : {}),
              }}
            >
              {failed && (
                <div className="image-missing img-studio-missing" role="status">
                  <ImageOff size={22} aria-hidden="true" />
                  <strong>{t('block.imageMissing')}</strong>
                  <span>{t('studio.missingHint')}</span>
                </div>
              )}
              {url && (
                <img
                  ref={imgRef}
                  src={url}
                  alt={block.content.alt || block.content.name}
                  draggable={false}
                  style={cropStyle(block.content.crop)}
                />
              )}
              <ImageAnnotationOverlay
                annotations={annotations}
                interactive
                tool={tool}
                style={style}
                selectedId={selectedId}
                disabled={locked}
                onSelect={(id) => {
                  setSelectedId(id);
                  if (id) setTool('select');
                }}
                onAdd={addAnnotation}
                onChange={(id, patch) => updateAnnotation(id, patch)}
                onOcrRegion={(ann) => void runRegionOcr(ann)}
              />
            </div>
          </div>
        </div>
        <div className="img-zoom-controls" role="group" aria-label={t('daily.image.zoomFit')}>
          <button
            type="button"
            aria-label={t('daily.image.zoomOut')}
            title={t('daily.image.zoomOut')}
            onClick={() => setZoom((z) => clampZoom(z / 1.25))}
          >
            <ZoomOut size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="img-zoom-value"
            title={t('daily.image.zoomFit')}
            onClick={() => setZoom(1)}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            aria-label={t('daily.image.zoomIn')}
            title={t('daily.image.zoomIn')}
            onClick={() => setZoom((z) => clampZoom(z * 1.25))}
          >
            <ZoomIn size={14} aria-hidden="true" />
          </button>
        </div>

        <div className="img-studio-dock" role="toolbar" aria-label={t('studio.toolbarLabel')}>
          <button
            type="button"
            className="img-dock-btn"
            disabled={locked}
            onClick={() => useUi.getState().openDialog({ type: 'crop', id: block.id })}
          >
            <Crop size={15} aria-hidden="true" />
            <span>{t('studio.tools.crop')}</span>
          </button>
          {toolItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className="img-dock-btn"
              aria-pressed={tool === item.id}
              disabled={locked}
              onClick={() => {
                setTool(item.id);
                if (item.id !== 'select') setSelectedId(null);
                setTab(item.id === 'ocr' ? 'ocr' : 'style');
              }}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
          <span className="img-dock-sep" aria-hidden="true" />
          <button
            type="button"
            className="img-dock-btn is-icon"
            aria-label={t('common.undo')}
            title={t('common.undo')}
            disabled={locked}
            onClick={() => services.store.undo()}
          >
            <Undo2 size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="img-dock-btn is-icon"
            aria-label={t('common.redo')}
            title={t('common.redo')}
            disabled={locked}
            onClick={() => services.store.redo()}
          >
            <Redo2 size={15} aria-hidden="true" />
          </button>
          <span className="img-dock-sep" aria-hidden="true" />
          <button
            type="button"
            className="img-dock-btn"
            disabled={locked}
            onClick={() => useUi.getState().openDialog({ type: 'transform', ids: [block.id] })}
          >
            <Wand2 size={15} aria-hidden="true" />
            <span>{t('studio.tools.adjust')}</span>
          </button>
          {annotations.length > 0 && (
            <button
              type="button"
              className="img-dock-btn is-primary"
              disabled={savingCopy}
              onClick={() => void saveAnnotatedCopy()}
            >
              <ImageDown size={15} aria-hidden="true" />
              <span>{savingCopy ? t('studio.tools.savingCopy') : t('studio.tools.saveCopy')}</span>
            </button>
          )}
          {annotations.length > 0 && !locked && (
            <button
              type="button"
              className="img-dock-btn"
              disabled={savingCopy}
              title={t('daily.image.flatten')}
              onClick={() => void flattenInPlace()}
            >
              <Layers size={15} aria-hidden="true" />
              <span>{t('daily.image.flatten')}</span>
            </button>
          )}
        </div>
      </div>

      <aside className="img-studio-panel" aria-label={t('studio.panelLabel')}>
        <div className="img-studio-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'style'}
            onClick={() => setTab('style')}
          >
            {t('studio.tabs.style')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'layers'}
            onClick={() => setTab('layers')}
          >
            {t('studio.tabs.layers')}
            {annotations.length > 0 ? ` (${annotations.length})` : ''}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'history'}
            onClick={() => setTab('history')}
          >
            {t('studio.tabs.history')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'ocr'}
            onClick={() => setTab('ocr')}
          >
            {t('studio.tabs.ocr')}
          </button>
        </div>

        <div className="img-studio-panel-body">
          {tab === 'style' && (
            <>
              <div className="img-prop-group">
                <span className="img-prop-label">{t('studio.props.tool')}</span>
                <div className="img-tool-grid">
                  {toolItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="img-tool-chip"
                      aria-pressed={tool === item.id}
                      title={item.label}
                      disabled={locked}
                      onClick={() => setTool(item.id)}
                    >
                      {item.icon}
                    </button>
                  ))}
                </div>
              </div>

              {(tool === 'shape' || selected?.kind === 'shape') && (
                <div className="img-prop-group">
                  <span className="img-prop-label">{t('studio.props.geometry')}</span>
                  <div className="ma-segmented">
                    <button
                      type="button"
                      aria-checked={activeShape === 'rect'}
                      disabled={locked}
                      onClick={() => updateStyle({ shape: 'rect' })}
                    >
                      {t('studio.props.rect')}
                    </button>
                    <button
                      type="button"
                      aria-checked={activeShape === 'ellipse'}
                      disabled={locked}
                      onClick={() => updateStyle({ shape: 'ellipse' })}
                    >
                      {t('studio.props.ellipse')}
                    </button>
                  </div>
                </div>
              )}

              {selected?.kind === 'text' && (
                <label className="img-prop-group">
                  <span className="img-prop-label">{t('studio.props.calloutText')}</span>
                  <input
                    className="ui-input"
                    disabled={locked}
                    value={selected.text ?? ''}
                    onChange={(e) =>
                      updateAnnotation(selected.id, { text: e.target.value.slice(0, 500) })
                    }
                  />
                </label>
              )}

              <div className="img-prop-group">
                <span className="img-prop-label">{t('studio.props.color')}</span>
                <div className="img-color-row">
                  {ANNOTATION_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      className="img-color-dot"
                      aria-label={t(`studio.colors.${c.key}`)}
                      aria-pressed={activeColor.toLowerCase() === c.hex}
                      disabled={locked}
                      style={{ background: c.hex }}
                      onClick={() => updateStyle({ color: c.hex })}
                    />
                  ))}
                </div>
              </div>

              <label className="img-prop-slider">
                <div className="img-prop-slider-head">
                  <span className="img-prop-label">{t('studio.props.opacity')}</span>
                  <span>{Math.round(activeOpacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={100}
                  step={5}
                  disabled={locked}
                  value={Math.round(activeOpacity * 100)}
                  onChange={(e) => updateStyle({ opacity: Number(e.target.value) / 100 })}
                />
              </label>

              <label className="img-prop-slider">
                <div className="img-prop-slider-head">
                  <span className="img-prop-label">{t('studio.props.thickness')}</span>
                  <span>{activeThickness} px</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={20}
                  step={1}
                  disabled={locked}
                  value={activeThickness}
                  onChange={(e) => updateStyle({ thickness: Number(e.target.value) })}
                />
              </label>

              <div className="img-prop-switches">
                {(tool === 'arrow' || selected?.kind === 'arrow') && (
                  <div className="inspector-switch">
                    <span>{t('studio.props.curved')}</span>
                    <Switch
                      label={t('studio.props.curved')}
                      checked={activeCurved}
                      onChange={(v) => !locked && updateStyle({ curved: v })}
                    />
                  </div>
                )}
                <div className="inspector-switch">
                  <span>{t('studio.props.fill')}</span>
                  <Switch
                    label={t('studio.props.fill')}
                    checked={activeFill}
                    onChange={(v) => !locked && updateStyle({ fill: v })}
                  />
                </div>
                <div className="inspector-switch">
                  <span>{t('studio.props.rounded')}</span>
                  <Switch
                    label={t('studio.props.rounded')}
                    checked={activeRounded}
                    onChange={(v) => !locked && updateStyle({ rounded: v })}
                  />
                </div>
                <div className="inspector-switch">
                  <span>{t('studio.props.shadow')}</span>
                  <Switch
                    label={t('studio.props.shadow')}
                    checked={activeShadow}
                    onChange={(v) => !locked && updateStyle({ shadow: v })}
                  />
                </div>
              </div>

              {selected && !locked && (
                <Button
                  variant="danger-ghost"
                  size="sm"
                  icon={<Trash2 size={13} aria-hidden="true" />}
                  onClick={() => removeAnnotation(selected.id)}
                >
                  {t('studio.props.removeSelected')}
                </Button>
              )}

              <div className="img-privacy-card">
                <Lock size={14} aria-hidden="true" />
                <div>
                  <strong>{t('studio.props.privateTitle')}</strong>
                  <span>{t('studio.props.privateDetail')}</span>
                </div>
              </div>
            </>
          )}

          {tab === 'layers' && (
            <div className="img-layers">
              {annotations.length === 0 ? (
                <div className="img-layers-empty">
                  <Layers size={20} aria-hidden="true" />
                  <strong>{t('studio.layers.emptyTitle')}</strong>
                  <p>{t('studio.layers.emptyHint')}</p>
                </div>
              ) : (
                <>
                  <ul className="img-layer-list">
                    {[...annotations].reverse().map((ann, visualIdx) => {
                      const isRenaming = renamingId === ann.id;
                      const summary = annotationSummary(ann, kindLabel);
                      return (
                        <li key={ann.id} data-selected={ann.id === selectedId || undefined}>
                          <button
                            type="button"
                            className="img-layer-eye"
                            aria-label={
                              ann.visible ? t('studio.layers.hide') : t('studio.layers.show')
                            }
                            disabled={locked}
                            onClick={() => updateAnnotation(ann.id, { visible: !ann.visible })}
                          >
                            {ann.visible ? (
                              <Eye size={13} aria-hidden="true" />
                            ) : (
                              <EyeOff size={13} aria-hidden="true" />
                            )}
                          </button>
                          {isRenaming ? (
                            <input
                              autoFocus
                              className="img-layer-rename"
                              aria-label={t('studio.layers.rename')}
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onBlur={() => {
                                updateAnnotation(ann.id, {
                                  label: renameDraft.trim() || undefined,
                                });
                                setRenamingId(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  updateAnnotation(ann.id, {
                                    label: renameDraft.trim() || undefined,
                                  });
                                  setRenamingId(null);
                                } else if (e.key === 'Escape') {
                                  e.stopPropagation();
                                  setRenamingId(null);
                                }
                              }}
                            />
                          ) : (
                            <button
                              type="button"
                              className="img-layer-select"
                              onClick={() => {
                                setSelectedId(ann.id);
                                setTool('select');
                              }}
                            >
                              <span
                                className="img-layer-dot"
                                style={{ background: ann.color }}
                                aria-hidden="true"
                              />
                              <span className="img-layer-text">
                                <strong>{summary}</strong>
                                <small>{kindLabel(ann.kind)}</small>
                              </span>
                            </button>
                          )}
                          <div className="img-layer-tools">
                            <button
                              type="button"
                              className="img-layer-eye"
                              aria-label={t('studio.layers.rename')}
                              disabled={locked}
                              onClick={() => {
                                setRenameDraft(ann.label ?? summary);
                                setRenamingId(ann.id);
                              }}
                            >
                              <Pencil size={11} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="img-layer-eye"
                              aria-label={t('studio.layers.moveUp')}
                              disabled={locked || visualIdx === 0}
                              onClick={() => moveLayer(ann.id, 1)}
                            >
                              <ArrowUp size={11} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="img-layer-eye"
                              aria-label={t('studio.layers.moveDown')}
                              disabled={locked || visualIdx === annotations.length - 1}
                              onClick={() => moveLayer(ann.id, -1)}
                            >
                              <ArrowDown size={11} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="ma-icon-danger"
                              aria-label={t('studio.layers.remove')}
                              disabled={locked}
                              onClick={() => removeAnnotation(ann.id)}
                            >
                              <Trash2 size={12} aria-hidden="true" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  <Button
                    variant="danger-ghost"
                    size="sm"
                    disabled={locked}
                    onClick={() => {
                      commitAnnotations([], t('studio.history.cleared'));
                      setSelectedId(null);
                    }}
                  >
                    {t('studio.layers.clearAll')}
                  </Button>
                </>
              )}
            </div>
          )}

          {tab === 'history' && (
            <div className="img-layers">
              {history.length <= 1 ? (
                <div className="img-layers-empty">
                  <History size={20} aria-hidden="true" />
                  <strong>{t('studio.history.emptyTitle')}</strong>
                  <p>{t('studio.history.emptyHint')}</p>
                </div>
              ) : (
                <ol className="img-history-list">
                  {history.map((entry, idx) => (
                    <li key={entry.id}>
                      <div>
                        <strong>{entry.label}</strong>
                        <small>{formatRelative(t.locale, entry.at)}</small>
                      </div>
                      {idx > 0 && (
                        <button
                          type="button"
                          className="ma-text-button"
                          disabled={locked}
                          onClick={() => commitAnnotations(entry.snapshot)}
                        >
                          <RotateCcw size={12} aria-hidden="true" /> {t('studio.history.restore')}
                        </button>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}

          {tab === 'ocr' && (
            <div className="img-ocr-panel">
              {regionOcrBusy && <p className="ma-hint">{t('studio.ocr.regionRunning')}</p>}
              {activeOcrRegion && (
                <div className="img-ocr-block">
                  <span className="img-prop-label">{t('studio.ocr.regionTitle')}</span>
                  {activeOcrRegion.ocrText ? (
                    <>
                      <pre className="ocr-text" tabIndex={0}>
                        {activeOcrRegion.ocrText}
                      </pre>
                      <div className="inspector-actions">
                        <Button
                          size="sm"
                          icon={<Copy size={13} aria-hidden="true" />}
                          onClick={() =>
                            void navigator.clipboard?.writeText(activeOcrRegion.ocrText ?? '')
                          }
                        >
                          {t('ocr.copy')}
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => actions.newTextFromPlain(activeOcrRegion.ocrText ?? '')}
                        >
                          {t('ocr.toText')}
                        </Button>
                      </div>
                    </>
                  ) : (
                    !regionOcrBusy && <p className="ma-hint">{t('studio.ocr.regionEmpty')}</p>
                  )}
                </div>
              )}

              <div className="img-ocr-block">
                <span className="img-prop-label">{t('studio.ocr.fullTitle')}</span>
                {ocrText === null ? (
                  <p className="ma-hint">
                    {ocrStatus.unavailable
                      ? t('ocr.unavailable')
                      : ocrBusy
                        ? t('ocr.running')
                        : t('studio.ocr.idleHint')}
                  </p>
                ) : ocrText === '' ? (
                  <p className="ma-hint">{t('ocr.empty')}</p>
                ) : (
                  <pre className="ocr-text" tabIndex={0}>
                    {ocrText}
                  </pre>
                )}
                <div className="inspector-actions">
                  {ocrText ? (
                    <>
                      <Button
                        size="sm"
                        icon={<Copy size={13} aria-hidden="true" />}
                        onClick={() => void navigator.clipboard?.writeText(ocrText)}
                      >
                        {t('ocr.copy')}
                      </Button>
                      <Button size="sm" onClick={() => actions.newTextFromPlain(ocrText)}>
                        {t('ocr.toText')}
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      variant="primary"
                      icon={<ScanText size={13} aria-hidden="true" />}
                      disabled={ocrBusy || !services.ocr}
                      onClick={() => services.ocr?.recognizeNow(block.id)}
                    >
                      {ocrBusy ? t('ocr.running') : t('ocr.run')}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
