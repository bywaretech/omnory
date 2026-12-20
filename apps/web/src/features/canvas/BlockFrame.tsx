import type { BlockId } from '@omnory/domain';
import { contentTitle } from '@omnory/domain';
import { CalendarClock, Lock, Pin } from 'lucide-react';
import { memo, useLayoutEffect, useRef } from 'react';
import { useDoc, useServices } from '../../app/services';
import { formatDateTime, formatDue, useT } from '../../i18n';
import { facetsActive, useUi } from '../../state/ui';
import { matchesFacets } from '../tags/facets';
import { BlockContent } from '../blocks/BlockContent';
import { CollapsedContent, CompactContent } from '../blocks/CompactContent';
import { CanvasImageToolbar } from '../images/CanvasImageToolbar';
import { useRemoteRect } from '../presence/useRemoteRect';

const HANDLES = ['nw', 'ne', 'sw', 'se', 'n', 's', 'w', 'e'] as const;

type Commands = ReturnType<typeof useServices>['commands'];
const measureQueues = new WeakMap<Commands, Map<BlockId, number>>();

function queueMeasure(commands: Commands, id: BlockId, height: number): void {
  let queue = measureQueues.get(commands);
  if (!queue) {
    const pending = new Map<BlockId, number>();
    queue = pending;
    measureQueues.set(commands, pending);
    requestAnimationFrame(() => {
      measureQueues.delete(commands);
      commands.setMeasuredHeights(pending);
    });
  }
  queue.set(id, height);
}

export const BlockFrame = memo(function BlockFrame({ id, lod }: { id: BlockId; lod: boolean }) {
  const services = useServices();
  const t = useT();
  const block = useDoc((s) => s.blocks.get(id));
  const placement = useDoc((s) => s.placements.get(id));
  const shown = useRemoteRect(placement);
  const selected = useUi((s) => s.selection.has(id));
  const single = useUi((s) => s.selection.size === 1);
  const editing = useUi((s) => s.editingId === id);
  const flashing = useUi((s) => s.flashId === id);
  const dimmed = useUi(
    (s) =>
      block !== undefined &&
      block.content.kind !== 'frame' &&
      facetsActive(s.facets) &&
      !matchesFacets(block, s.facets),
  );
  const ref = useRef<HTMLDivElement>(null);
  const autoHeight = placement?.autoHeight ?? false;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !autoHeight) return;
    const observer = new ResizeObserver(([entry]) => {
      const height = entry?.borderBoxSize[0]?.blockSize ?? el.offsetHeight;
      queueMeasure(services.commands, id, Math.ceil(height));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [id, autoHeight, services]);

  if (!block || !placement || !shown || block.deletedAt !== null) return null;
  const kind = block.content.kind;
  const isFrame = kind === 'frame';
  const title = contentTitle(block.content) || t('common.untitled');
  const collapsed = placement.collapsed && !editing && !isFrame;
  const compact = lod && !editing && !collapsed && !isFrame;
  const due = block.dueAt ?? null;
  const overdue = due !== null && due < Date.now();

  return (
    <div
      ref={ref}
      className="block"
      data-block-id={id}
      data-kind={kind}
      data-selected={selected || undefined}
      data-editing={editing || undefined}
      data-locked={block.locked || undefined}
      data-color={block.color ?? undefined}
      data-flash={flashing || undefined}
      data-grouped={placement.group ? true : undefined}
      data-collapsed={collapsed || undefined}
      data-pinned={block.pinned || undefined}
      data-dimmed={(dimmed && !selected) || undefined}
      tabIndex={-1}
      role="article"
      aria-label={t('canvas.blockLabel', { kind: t(`kinds.${kind}`), title })}
      aria-current={selected ? 'true' : undefined}
      data-remote-move={shown !== placement || undefined}
      style={{
        transform: `translate(${shown.x}px, ${shown.y}px)`,
        width: shown.w,
        height: placement.autoHeight || collapsed ? undefined : shown.h,
        minHeight:
          placement.autoHeight && placement.minH && !collapsed ? placement.minH : undefined,
        zIndex: isFrame ? Math.min(-1, placement.z - 1_000_000) : editing ? 100_000 : placement.z,
      }}
    >
      {collapsed ? (
        <CollapsedContent
          block={block}
          onExpand={() => services.commands.setCollapsed([id], false)}
        />
      ) : compact ? (
        <CompactContent block={block} />
      ) : (
        <BlockContent block={block} editing={editing} surface="canvas" />
      )}
      {(block.locked || block.pinned || due !== null) && !isFrame && (
        <span className="block-badges">
          {due !== null && (
            <span
              className="block-badge block-due"
              data-overdue={overdue || undefined}
              title={t('daily.due.dueOn', { when: formatDateTime(t.locale, due) })}
            >
              <CalendarClock size={11} aria-hidden="true" />
              {formatDue(t.locale, due)}
            </span>
          )}
          {block.pinned && (
            <span className="block-badge" title={t('daily.pin.badge')}>
              <Pin size={11} aria-hidden="true" />
            </span>
          )}
          {block.locked && (
            <span className="block-badge" title={t('block.locked')}>
              <Lock size={11} aria-hidden="true" />
            </span>
          )}
        </span>
      )}
      {selected && single && !block.locked && !editing && (
        <div className="handles" aria-hidden="true">
          {HANDLES.map((h) => (
            <span key={h} className="handle" data-handle={h} />
          ))}
        </div>
      )}
      {selected && single && !block.locked && !editing && !collapsed && kind === 'image' && (
        <CanvasImageToolbar id={id} />
      )}
    </div>
  );
});
