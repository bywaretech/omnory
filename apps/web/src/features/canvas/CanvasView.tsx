import type { BlockId } from '@omnory/domain';
import { gridSpacing, inflate, screenToWorld, smoothPath } from '@omnory/workspace';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';
import { localPresence } from '../presence/local';
import { PresenceEdges } from '../presence/PresenceEdges';
import { PresenceLayer } from '../presence/PresenceLayer';
import { cameraStore } from '../../state/camera';
import { usePrefs } from '../../state/prefs';
import { useUi } from '../../state/ui';
import { BlockFrame } from './BlockFrame';
import { ConnectorLayer } from './ConnectorLayer';
import { EmptyState } from './EmptyState';
import { createGestureController, type DraftConnector } from './gestures';
import { GuidesLayer, MarqueeLayer } from './Overlays';

const LOD_THRESHOLD = 0.36;
const OVERSCAN = 480;
const MOUNT_BATCH = 48;

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export function CanvasView() {
  const services = useServices();
  const actions = useActions();
  const t = useT();
  const viewportRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const inkRef = useRef<SVGPathElement>(null);
  const [visible, setVisible] = useState<BlockId[]>([]);
  const [lod, setLod] = useState(false);
  const [draft, setDraft] = useState<DraftConnector | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [isEmpty, setIsEmpty] = useState(() => services.spatial.index.size === 0);
  const space = useRef(false);
  const grid = usePrefs((s) => s.grid);
  const tool = useUi((s) => s.tool);

  const gestures = useMemo(
    () =>
      createGestureController(services, actions, {
        viewport: () => viewportRef.current,
        setDraft,
        spaceHeld: () => space.current,
        drawPath: (points) => {
          const path = inkRef.current;
          if (!path) return;
          path.setAttribute('d', points ? smoothPath(points) : '');
          path.setAttribute('stroke-width', String(2.25 / cameraStore.camera.zoom));
        },
      }),
    [services, actions],
  );

  const cull = useRef<number | null>(null);
  const mounted = useRef<ReadonlySet<BlockId>>(new Set());
  const scheduleCull = useCallback(() => {
    if (cull.current !== null) return;
    cull.current = requestAnimationFrame(() => {
      cull.current = null;
      const { zoom } = cameraStore.camera;
      const view = cameraStore.visibleRect();
      const wanted = new Set(
        services.spatial.index.search(inflate(view, OVERSCAN / zoom)) as BlockId[],
      );
      const { selection, editingId } = useUi.getState();
      const urgent = new Set<BlockId>();
      for (const id of selection)
        if (services.store.getState().blocks.get(id)?.deletedAt === null) urgent.add(id);
      if (editingId) urgent.add(editingId);
      const next: BlockId[] = [];
      const pending: BlockId[] = [];
      for (const id of new Set([...wanted, ...urgent]))
        (mounted.current.has(id) || urgent.has(id) ? next : pending).push(id);
      if (pending.length > MOUNT_BATCH) {
        const onScreen = new Set(services.spatial.index.search(view));
        pending.sort((a, b) => Number(onScreen.has(b)) - Number(onScreen.has(a)));
        next.push(...pending.slice(0, MOUNT_BATCH));
        scheduleCull();
      } else next.push(...pending);
      next.sort();
      mounted.current = new Set(next);
      setVisible((prev) => (sameIds(prev, next) ? prev : next));
      setLod(zoom < LOD_THRESHOLD);
      setIsEmpty(services.spatial.index.size === 0);
    });
  }, [services]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current!;
    const world = worldRef.current!;
    let settle: ReturnType<typeof setTimeout> | undefined;
    let lastZoom = Number.NaN;
    const apply = () => {
      const { x, y, zoom } = cameraStore.camera;
      world.style.transform = `translate3d(${(-x * zoom).toFixed(2)}px, ${(-y * zoom).toFixed(2)}px, 0) scale(${zoom})`;
      const spacing = gridSpacing(zoom) * zoom;
      if (zoom !== lastZoom) {
        lastZoom = zoom;
        viewport.style.setProperty('--zoom', String(zoom));
        viewport.style.setProperty('--inv-zoom', String(1 / zoom));
        viewport.style.setProperty('--grid-size', `${spacing}px`);
      }
      viewport.style.setProperty('--grid-x', `${(-x * zoom) % spacing}px`);
      viewport.style.setProperty('--grid-y', `${(-y * zoom) % spacing}px`);
      world.classList.add('is-moving');
      clearTimeout(settle);
      settle = setTimeout(() => world.classList.remove('is-moving'), 140);
      scheduleCull();
    };
    apply();
    const unsubscribe = cameraStore.subscribe(apply);
    const observer = new ResizeObserver(([entry]) => {
      if (entry) cameraStore.setViewport(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(viewport);
    return () => {
      unsubscribe();
      observer.disconnect();
      clearTimeout(settle);
    };
  }, [scheduleCull]);

  useEffect(() => {
    const offStore = services.store.subscribe(scheduleCull);
    const offUi = useUi.subscribe((s, p) => {
      if (s.selection !== p.selection || s.editingId !== p.editingId) scheduleCull();
    });
    return () => {
      offStore();
      offUi();
    };
  }, [services, scheduleCull]);

  useEffect(() => {
    const viewport = viewportRef.current!;
    const wheel = (event: WheelEvent) => gestures.onWheel(event);
    viewport.addEventListener('wheel', wheel, { passive: false });
    viewport.addEventListener('gesturestart', gestures.onGestureStart);
    viewport.addEventListener('gesturechange', gestures.onGestureChange);
    const keydown = (event: KeyboardEvent) => {
      if (gestures.onKeyDown(event)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.code === 'Space' && !event.repeat && !isTyping(event.target)) {
        space.current = true;
        viewport.classList.add('space-pan');
      }
    };
    const keyup = (event: KeyboardEvent) => {
      if (event.code === 'Space') {
        space.current = false;
        viewport.classList.remove('space-pan');
      }
    };
    window.addEventListener('keydown', keydown, true);
    window.addEventListener('keyup', keyup);
    return () => {
      viewport.removeEventListener('wheel', wheel);
      viewport.removeEventListener('gesturestart', gestures.onGestureStart);
      viewport.removeEventListener('gesturechange', gestures.onGestureChange);
      window.removeEventListener('keydown', keydown, true);
      window.removeEventListener('keyup', keyup);
    };
  }, [gestures]);

  const worldPoint = (event: { clientX: number; clientY: number }) => {
    const rect = viewportRef.current!.getBoundingClientRect();
    return screenToWorld(cameraStore.camera, {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    });
  };

  useEffect(() => () => localPresence.set({ cursor: null, drag: null }), []);

  const pointAt = (event: { clientX: number; clientY: number }) => {
    const { x, y } = worldPoint(event);
    localPresence.set({ cursor: { x: Math.round(x), y: Math.round(y) } });
  };

  return (
    <div
      ref={viewportRef}
      className="canvas"
      data-tour="canvas"
      data-tool={tool}
      data-grid={grid}
      data-lod={lod}
      role="application"
      aria-roledescription={t('canvas.label')}
      aria-label={t('canvas.label')}
      aria-describedby="canvas-description"
      tabIndex={0}
      onPointerDown={(e) => gestures.onPointerDown(e.nativeEvent)}
      onPointerMove={(e) => {
        pointAt(e);
        gestures.onPointerMove(e.nativeEvent);
      }}
      onPointerLeave={() => localPresence.set({ cursor: null })}
      onPointerUp={(e) => gestures.onPointerUp(e.nativeEvent)}
      onPointerCancel={(e) => gestures.onPointerCancel(e.nativeEvent)}
      onDoubleClick={(event) => {
        const handle = gestures.takeHandleDoubleClick();
        if (handle) {
          if (handle.handle === 's' || handle.handle === 'n')
            services.commands.resetHeight(handle.id);
          return;
        }
        const target =
          (document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null) ??
          (event.target as HTMLElement);
        if (
          target.closest('[data-editing="true"]') ||
          useUi.getState().tool !== 'select' ||
          actions.createdRecently()
        )
          return;
        const blockEl = target.closest<HTMLElement>('[data-block-id]');
        if (blockEl) {
          if (target.closest('input, button, a, [data-interactive]')) return;
          actions.startEditing(blockEl.dataset['blockId'] as BlockId);
          return;
        }
        if (target.closest('[data-connector-id], [data-stop-canvas]')) return;
        const p = worldPoint(event);
        actions.createText({ x: p.x - 18, y: p.y - 22 });
      }}
      onContextMenu={(event) => {
        const target = event.target as HTMLElement;
        if (target.closest('[data-editing="true"]') || target.closest('input, textarea')) return;
        event.preventDefault();
        const world = worldPoint(event);
        const blockEl = target.closest<HTMLElement>('[data-block-id]');
        const connectorEl = target.closest<HTMLElement>('[data-connector-id]');
        const ui = useUi.getState();
        if (blockEl) {
          const id = blockEl.dataset['blockId'] as BlockId;
          if (!ui.selection.has(id)) ui.select(actions.expandGroups([id]));
          ui.setContextMenu({
            x: event.clientX,
            y: event.clientY,
            world,
            target: { type: 'blocks', ids: [...useUi.getState().selection] },
          });
        } else if (connectorEl) {
          const id = connectorEl.dataset['connectorId'] as never;
          ui.selectConnector(id);
          ui.setContextMenu({
            x: event.clientX,
            y: event.clientY,
            world,
            target: { type: 'connector', id },
          });
        } else {
          ui.setContextMenu({
            x: event.clientX,
            y: event.clientY,
            world,
            target: { type: 'canvas' },
          });
        }
      }}
      onDragOver={(event) => {
        if (
          ![...event.dataTransfer.types].some(
            (type) => type === 'Files' || type.startsWith('text/'),
          )
        )
          return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        setDropActive(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropActive(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDropActive(false);
        void actions.pasteData(event.dataTransfer, worldPoint(event));
      }}
    >
      <p id="canvas-description" className="sr-only">
        {t('canvas.description')}
      </p>
      <div className="canvas-grid" aria-hidden="true" />
      <div ref={worldRef} className="canvas-world">
        <ConnectorLayer draft={draft} />
        {visible.map((id) => (
          <BlockFrame key={id} id={id} lod={lod} />
        ))}
        <svg className="ink-draft" aria-hidden="true">
          <path
            ref={inkRef}
            fill="none"
            stroke="var(--text)"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <GuidesLayer />
        <PresenceLayer />
      </div>
      <MarqueeLayer />
      <PresenceEdges />
      {isEmpty && <EmptyState />}
      {dropActive && (
        <div className="drop-overlay" aria-hidden="true">
          <span>{t('canvas.dropHere')}</span>
        </div>
      )}
    </div>
  );
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el?.closest?.('input, textarea, select, [contenteditable="true"], .cm-editor'));
}
