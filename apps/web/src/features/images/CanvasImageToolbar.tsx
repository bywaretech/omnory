import type { BlockId } from '@omnory/domain';
import {
  ArrowUpRight,
  Crop,
  Grid2x2,
  Highlighter,
  ScanText,
  Square,
  Type,
  Wand2,
} from 'lucide-react';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';

export function CanvasImageToolbar({ id }: { id: BlockId }) {
  const t = useT();
  const openStudio = (initialTool: string) =>
    useUi.getState().openDialog({ type: 'focus', id, initialTool });

  return (
    <div
      className="canvas-img-toolbar"
      role="toolbar"
      aria-label={t('studio.toolbarLabel')}
      data-stop-canvas
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={() => useUi.getState().openDialog({ type: 'crop', id })}
        title={t('studio.tools.crop')}
      >
        <Crop size={14} aria-hidden="true" />
        <span>{t('studio.tools.crop')}</span>
      </button>
      <button type="button" onClick={() => openStudio('arrow')} title={t('studio.tools.arrow')}>
        <ArrowUpRight size={14} aria-hidden="true" />
        <span>{t('studio.tools.arrow')}</span>
      </button>
      <button
        type="button"
        onClick={() => openStudio('highlight')}
        title={t('studio.tools.highlight')}
      >
        <Highlighter size={14} aria-hidden="true" />
        <span>{t('studio.tools.highlight')}</span>
      </button>
      <button type="button" onClick={() => openStudio('text')} title={t('studio.tools.text')}>
        <Type size={14} aria-hidden="true" />
        <span>{t('studio.tools.text')}</span>
      </button>
      <button type="button" onClick={() => openStudio('blur')} title={t('studio.tools.blur')}>
        <Grid2x2 size={14} aria-hidden="true" />
        <span>{t('studio.tools.blur')}</span>
      </button>
      <button type="button" onClick={() => openStudio('shape')} title={t('studio.tools.shape')}>
        <Square size={14} aria-hidden="true" />
        <span>{t('studio.tools.shape')}</span>
      </button>
      <button type="button" onClick={() => openStudio('ocr')} title={t('studio.tools.ocr')}>
        <ScanText size={14} aria-hidden="true" />
        <span>OCR</span>
      </button>
      <span className="dock-sep" aria-hidden="true" />
      <button
        type="button"
        onClick={() => useUi.getState().openDialog({ type: 'transform', ids: [id] })}
        title={t('studio.tools.adjust')}
      >
        <Wand2 size={14} aria-hidden="true" />
        <span>{t('studio.tools.adjust')}</span>
      </button>
    </div>
  );
}
