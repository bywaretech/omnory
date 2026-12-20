import { placementRect } from '@omnory/application';
import type { BlockId, CropRect } from '@omnory/domain';
import { Button, Dialog } from '@omnory/ui';
import { useRef, useState } from 'react';
import { useDoc, useServices } from '../../app/services';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { useAssetUrl } from './useAssetUrl';

type Corner = 'nw' | 'ne' | 'sw' | 'se';
const MIN = 0.05;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export default function CropDialog({ id }: { id: BlockId }) {
  const t = useT();
  const services = useServices();
  const block = useDoc((s) => s.blocks.get(id));
  const content = block?.content.kind === 'image' ? block.content : null;
  const { url } = useAssetUrl(content?.assetId ?? ('' as never));
  const [crop, setCrop] = useState<CropRect>(content?.crop ?? { x: 0, y: 0, w: 1, h: 1 });
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    mode: 'move' | Corner;
    start: { x: number; y: number };
    origin: CropRect;
  } | null>(null);
  const close = () => useUi.getState().closeDialog();
  if (!content || !block) return null;

  const ratio = content.width > 0 && content.height > 0 ? content.width / content.height : 4 / 3;
  const stageW = Math.min(720, 480 * ratio);
  const stageH = stageW / ratio;

  const point = (event: React.PointerEvent) => {
    const r = stage.current!.getBoundingClientRect();
    return { x: (event.clientX - r.left) / r.width, y: (event.clientY - r.top) / r.height };
  };

  const onMove = (event: React.PointerEvent) => {
    const state = drag.current;
    if (!state) return;
    const p = point(event);
    const dx = p.x - state.start.x;
    const dy = p.y - state.start.y;
    const o = state.origin;
    if (state.mode === 'move') {
      setCrop({ ...o, x: clamp(o.x + dx, 0, 1 - o.w), y: clamp(o.y + dy, 0, 1 - o.h) });
      return;
    }
    let { x, y, w, h } = o;
    if (state.mode.includes('w')) {
      const nx = clamp(o.x + dx, 0, o.x + o.w - MIN);
      w = o.w + (o.x - nx);
      x = nx;
    }
    if (state.mode.includes('e')) w = clamp(o.w + dx, MIN, 1 - o.x);
    if (state.mode.includes('n')) {
      const ny = clamp(o.y + dy, 0, o.y + o.h - MIN);
      h = o.h + (o.y - ny);
      y = ny;
    }
    if (state.mode.includes('s')) h = clamp(o.h + dy, MIN, 1 - o.y);
    setCrop({ x, y, w, h });
  };

  const apply = (next: CropRect | null) => {
    const normalized = next && next.w > 0.995 && next.h > 0.995 ? null : next;
    const placement = services.store.getState().placements.get(id);
    const aspect = normalized
      ? (normalized.h * content.height) / (normalized.w * content.width)
      : content.height / content.width;
    services.store.commit('crop', [
      {
        kind: 'block',
        id,
        before: block,
        after: { ...block, content: { ...content, crop: normalized }, updatedAt: Date.now() },
      },
      ...(placement && Number.isFinite(aspect)
        ? [
            {
              kind: 'placement' as const,
              id,
              before: placement,
              after: {
                ...placement,
                h: Math.max(40, Math.round(placementRect(placement).w * aspect)),
              },
            },
          ]
        : []),
    ]);
    close();
  };

  return (
    <Dialog
      open
      onClose={close}
      size="lg"
      title={t('crop.title')}
      description={t('crop.description')}
      footer={
        <>
          <Button variant="ghost" onClick={() => apply(null)}>
            {t('crop.reset')}
          </Button>
          <Button onClick={close}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={() => apply(crop)}>
            {t('common.apply')}
          </Button>
        </>
      }
    >
      <div className="ui-dialog-body crop-body">
        <div
          ref={stage}
          className="crop-stage"
          style={{ width: stageW, height: stageH }}
          onPointerMove={onMove}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
        >
          {url && <img src={url} alt={content.alt || content.name} />}
          <div
            className="crop-rect"
            role="group"
            aria-label={t('crop.title')}
            style={{
              left: `${crop.x * 100}%`,
              top: `${crop.y * 100}%`,
              width: `${crop.w * 100}%`,
              height: `${crop.h * 100}%`,
            }}
            onPointerDown={(event) => {
              const corner = (event.target as HTMLElement).dataset['corner'] as Corner | undefined;
              event.currentTarget.parentElement!.setPointerCapture(event.pointerId);
              drag.current = { mode: corner ?? 'move', start: point(event), origin: crop };
            }}
          >
            {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
              <span key={corner} className="crop-handle" data-corner={corner} />
            ))}
          </div>
        </div>
        <p className="ui-hint">
          {Math.round(crop.w * content.width)} × {Math.round(crop.h * content.height)} px ·{' '}
          {t('crop.original')}
        </p>
      </div>
    </Dialog>
  );
}
