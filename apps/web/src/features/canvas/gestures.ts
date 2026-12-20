import { type Change, placementChange, placementRect } from '@omnory/application';
import { type BlockId, type Placement } from '@omnory/domain';
import {
  type Camera,
  clamp,
  inflate,
  normalizeRect,
  panBy,
  type Point,
  pointsBounds,
  screenToWorld,
  simplifyPoints,
  snapRect,
  unionRects,
  zoomAt,
} from '@omnory/workspace';
import type { Actions } from '../../app/actions';
import type { AppServices } from '../../app/services';
import { tr } from '../../app/tr';
import { cameraStore } from '../../state/camera';
import { usePrefs } from '../../state/prefs';
import { useUi } from '../../state/ui';
import { localPresence } from '../presence/local';
import { heldByPeer } from '../presence/store';

type ResizeHandle = 'e' | 'w' | 'se' | 'sw' | 'ne' | 'nw' | 'n' | 's';

type Gesture =
  | { kind: 'pan'; start: Point; camera: Camera }
  | { kind: 'marquee'; origin: Point; additive: boolean; base: ReadonlySet<BlockId> }
  | {
      kind: 'drag';
      ids: BlockId[];
      originals: Map<BlockId, Placement>;
      start: Point;
      startScreen: Point;
      moved: boolean;
    }
  | {
      kind: 'resize';
      id: BlockId;
      handle: ResizeHandle;
      original: Placement;
      start: Point;
      aspect: number | null;
      last?: { x: number; y: number; w: number; h: number; minH: number | null };
    }
  | { kind: 'connect'; from: BlockId; current: Point; target: BlockId | null }
  | { kind: 'draw'; points: number[] }
  | { kind: 'create'; startScreen: Point; world: Point }
  | { kind: 'pinch'; distance: number; mid: Point; camera: Camera };

export interface DraftConnector {
  from: BlockId;
  to: Point;
  target: BlockId | null;
}

interface GestureHost {
  viewport: () => HTMLElement | null;
  setDraft: (draft: DraftConnector | null) => void;
  drawPath: (points: number[] | null) => void;
  spaceHeld: () => boolean;
}

const INTERACTIVE =
  'input, textarea, select, button, a, [contenteditable="true"], [data-interactive]';
const MIN_W = 120;
const MIN_H = 44;

export function createGestureController(
  services: AppServices,
  actions: Actions,
  host: GestureHost,
) {
  const { store, commands, spatial } = services;
  let gesture: Gesture | null = null;
  let pointerId: number | null = null;
  let frame: number | null = null;
  let lastEvent: PointerEvent | null = null;
  const touches = new Map<number, Point>();
  let lastInk: { id: BlockId; at: number } | null = null;
  let lastHandle: { id: BlockId; handle: ResizeHandle; at: number } | null = null;
  let press: {
    timer: ReturnType<typeof setTimeout>;
    x: number;
    y: number;
    id: BlockId | null;
  } | null = null;

  const cancelPress = () => {
    if (press) clearTimeout(press.timer);
    press = null;
  };

  function startPress(
    event: PointerEvent,
    id: BlockId | null,
    base: ReadonlySet<BlockId> = new Set(),
  ) {
    cancelPress();
    const x = event.clientX;
    const y = event.clientY;
    const timer = setTimeout(() => {
      press = null;
      if (touches.size > 1) return;
      navigator.vibrate?.(12);
      if (id) {
        if (gesture?.kind === 'drag' && gesture.moved) return;
        finish();
        const next = new Set(base);
        const members = commands.groupMembers(id);
        const all = members.every((m) => next.has(m));
        for (const m of members) {
          if (all) next.delete(m);
          else next.add(m);
        }
        ui().select(next);
        ui().announce(tr('daily.mobile.longPress'));
        return;
      }
      if (gesture?.kind !== 'pan') return;
      const camera = gesture.camera;
      cameraStore.set(camera);
      finish();
      const p = local({ clientX: x, clientY: y });
      const selected = [...ui().selection];
      ui().setContextMenu({
        x,
        y,
        world: screenToWorld(camera, p),
        target: selected.length > 0 ? { type: 'blocks', ids: selected } : { type: 'canvas' },
      });
    }, 480);
    press = { timer, x, y, id };
  }

  const ui = () => useUi.getState();
  const local = (event: { clientX: number; clientY: number }): Point => {
    const rect = host.viewport()!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  function blockAt(event: { clientX: number; clientY: number }, exclude?: BlockId): BlockId | null {
    const elements = document.elementsFromPoint(event.clientX, event.clientY);
    for (const el of elements) {
      const id = (el as HTMLElement)
        .closest?.('[data-block-id]')
        ?.getAttribute('data-block-id') as BlockId | null;
      if (id && id !== exclude) return id;
    }
    return null;
  }

  function begin(event: PointerEvent, next: Gesture) {
    cameraStore.cancel();
    gesture = next;
    pointerId = event.pointerId;
    host.viewport()?.setPointerCapture(event.pointerId);
  }

  function onPointerDown(event: PointerEvent) {
    const target = event.target as HTMLElement;
    if (event.pointerType === 'touch') {
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touches.size === 2) {
        cancelPress();
        cameraStore.cancel();
        const [a, b] = [...touches.values()] as [Point, Point];
        if (gesture?.kind === 'drag' && gesture.moved) cancelDrag();
        gesture = {
          kind: 'pinch',
          distance: Math.hypot(a.x - b.x, a.y - b.y),
          mid: local({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }),
          camera: cameraStore.camera,
        };
        return;
      }
    }
    if (event.button === 2 || gesture) return;
    if (target.closest('[data-editing="true"]') || target.closest('[data-stop-canvas]')) return;
    const blockEl = target.closest<HTMLElement>('[data-block-id]');
    if (blockEl && target.closest(INTERACTIVE) && !target.closest('[data-handle]')) return;

    const tool = ui().tool;
    const p = local(event);
    const w = screenToWorld(cameraStore.camera, p);

    if (
      event.button === 1 ||
      host.spaceHeld() ||
      tool === 'hand' ||
      (event.pointerType === 'touch' && !blockEl)
    ) {
      event.preventDefault();
      begin(event, { kind: 'pan', start: p, camera: cameraStore.camera });
      if (event.pointerType === 'touch' && !blockEl && touches.size === 1) startPress(event, null);
      host.viewport()?.classList.add('is-panning');
      return;
    }
    if (event.button !== 0) return;
    if (tool === 'pen') {
      event.preventDefault();
      if (ui().editingId) actions.stopEditing();
      begin(event, { kind: 'draw', points: [w.x, w.y] });
      host.drawPath([w.x, w.y]);
      return;
    }

    const handle = target.closest<HTMLElement>('[data-handle]');
    if (handle && blockEl) {
      event.preventDefault();
      const id = blockEl.dataset['blockId'] as BlockId;
      const original = store.getState().placements.get(id);
      const block = store.getState().blocks.get(id);
      if (!original || block?.locked || heldByPeer(id)) return;
      const keepAspect = block?.content.kind === 'image';
      lastHandle = { id, handle: handle.dataset['handle'] as ResizeHandle, at: performance.now() };
      begin(event, {
        kind: 'resize',
        id,
        handle: handle.dataset['handle'] as ResizeHandle,
        original,
        start: w,
        aspect: keepAspect ? original.h / original.w : null,
      });
      return;
    }

    const connectorEl = target.closest<HTMLElement>('[data-connector-id]');
    if (connectorEl && !blockEl) {
      if (ui().editingId) actions.stopEditing();
      ui().selectConnector(connectorEl.dataset['connectorId'] as never);
      return;
    }

    if (blockEl) {
      const id = blockEl.dataset['blockId'] as BlockId;
      if (tool === 'connect') {
        event.preventDefault();
        begin(event, { kind: 'connect', from: id, current: w, target: null });
        host.setDraft({ from: id, to: w, target: null });
        return;
      }
      if (ui().editingId && ui().editingId !== id) actions.stopEditing();
      const previousSelection = new Set(ui().selection);
      const members = commands.groupMembers(id);
      if (event.shiftKey || event.metaKey || event.ctrlKey) {
        ui().toggleSelection(members);
        if (!ui().selection.has(id)) return;
      } else if (!ui().selection.has(id)) {
        ui().select(members);
      }
      blockEl.focus({ preventScroll: true });
      event.preventDefault();
      const selected = [...ui().selection].filter((sid) => {
        const b = store.getState().blocks.get(sid);
        return b && !b.locked && b.deletedAt === null && !heldByPeer(sid);
      });
      if (selected.length === 0) return;
      const ids = [...selected];
      const seen = new Set(ids);
      for (const sid of selected) {
        if (!spatial.frames.has(sid)) continue;
        for (const inner of commands.frameContents(sid)) {
          if (seen.has(inner) || store.getState().blocks.get(inner)?.locked) continue;
          if (heldByPeer(inner)) continue;
          seen.add(inner);
          ids.push(inner);
        }
      }
      const originals = new Map(
        ids
          .map((sid) => [sid, store.getState().placements.get(sid)!] as const)
          .filter(([, p]) => Boolean(p)),
      );
      begin(event, { kind: 'drag', ids, originals, start: w, startScreen: p, moved: false });
      if (event.pointerType === 'touch') startPress(event, id, previousSelection);
      return;
    }

    if (actions.createdRecently()) return;
    if (ui().editingId) actions.stopEditing();
    if (tool === 'connect') return;
    host.viewport()?.focus({ preventScroll: true });
    if (spatial.index.size === 0 && !event.shiftKey) {
      begin(event, { kind: 'create', startScreen: p, world: w });
      return;
    }
    const additive = event.shiftKey || event.metaKey || event.ctrlKey;
    if (!additive) ui().clearSelection();
    begin(event, {
      kind: 'marquee',
      origin: w,
      additive,
      base: additive ? new Set(ui().selection) : new Set(),
    });
  }

  function shareDrag(ids: readonly BlockId[]) {
    const { placements } = store.getState();
    localPresence.set({
      drag: ids.slice(0, 60).flatMap((id) => {
        const p = placements.get(id);
        return p ? [{ id, x: p.x, y: p.y, w: p.w, h: p.h }] : [];
      }),
    });
  }

  function update() {
    frame = null;
    const event = lastEvent;
    if (!event || !gesture) return;
    const p = local(event);
    const w = screenToWorld(cameraStore.camera, p);
    switch (gesture.kind) {
      case 'pan': {
        const dx = p.x - gesture.start.x;
        const dy = p.y - gesture.start.y;
        cameraStore.set(panBy(gesture.camera, dx, dy));
        break;
      }
      case 'marquee': {
        const area = normalizeRect(gesture.origin, w);
        const origin = cameraStore.camera;
        ui().setMarquee({
          x: (area.x - origin.x) * origin.zoom,
          y: (area.y - origin.y) * origin.zoom,
          w: area.w * origin.zoom,
          h: area.h * origin.zoom,
        });
        const hits = (spatial.index.search(area, 'intersect') as BlockId[]).filter((id) => {
          if (!spatial.frames.has(id)) return true;
          const f = store.getState().placements.get(id);
          return (
            f !== undefined &&
            f.x >= area.x &&
            f.y >= area.y &&
            f.x + f.w <= area.x + area.w &&
            f.y + f.h <= area.y + area.h
          );
        });
        ui().select(new Set([...gesture.base, ...actions.expandGroups(hits)]));
        break;
      }
      case 'drag': {
        if (
          !gesture.moved &&
          Math.hypot(p.x - gesture.startScreen.x, p.y - gesture.startScreen.y) < 3
        )
          return;
        gesture.moved = true;
        host.viewport()?.classList.add('is-dragging');
        let dx = w.x - gesture.start.x;
        let dy = w.y - gesture.start.y;
        const union = unionRects([...gesture.originals.values()].map(placementRect))!;
        const moving = { ...union, x: union.x + dx, y: union.y + dy };
        if (usePrefs.getState().snap && !event.altKey) {
          const ids = new Set<string>(gesture.ids);
          const candidates = (
            spatial.index.search(inflate(moving, 400 / cameraStore.camera.zoom)) as BlockId[]
          )
            .filter((id) => !ids.has(id))
            .map((id) => store.getState().placements.get(id))
            .filter((pl): pl is Placement => Boolean(pl))
            .map(placementRect);
          const snap = snapRect(moving, candidates, 6 / cameraStore.camera.zoom);
          dx += snap.dx;
          dy += snap.dy;
          ui().setGuides(snap.guides);
        } else ui().setGuides([]);
        const changes: Change[] = [];
        for (const [id, original] of gesture.originals) {
          const current = store.getState().placements.get(id);
          if (current)
            changes.push(
              placementChange(current, {
                ...current,
                x: Math.round(original.x + dx),
                y: Math.round(original.y + dy),
              }),
            );
        }
        store.preview(changes);
        shareDrag(gesture.ids);
        break;
      }
      case 'resize': {
        const { original, handle } = gesture;
        const dx = w.x - gesture.start.x;
        const dy = w.y - gesture.start.y;
        let { x, y, w: width, h: height } = original;
        const vertical = handle.includes('s') || handle.includes('n');
        if (handle.includes('e')) width = Math.max(MIN_W, original.w + dx);
        if (handle.includes('w')) {
          width = Math.max(MIN_W, original.w - dx);
          x = original.x + original.w - width;
        }
        if (handle.includes('s')) height = Math.max(MIN_H, original.h + dy);
        if (handle.includes('n')) height = Math.max(MIN_H, original.h - dy);
        if (gesture.aspect && !event.shiftKey) height = Math.round(width * gesture.aspect);
        if (handle.includes('n') || (gesture.aspect && handle.includes('n')))
          y = original.y + original.h - height;
        const current = store.getState().placements.get(gesture.id);
        if (current) {
          const minH = original.autoHeight ? (vertical ? Math.round(height) : original.minH) : null;
          store.preview([
            placementChange(current, {
              ...current,
              x: Math.round(x),
              y: Math.round(y),
              w: Math.round(width),
              h: Math.round(height),
              minH,
            }),
          ]);
          shareDrag([gesture.id]);
          gesture.last = {
            x: Math.round(x),
            y: Math.round(y),
            w: Math.round(width),
            h: Math.round(height),
            minH,
          };
        }
        break;
      }
      case 'connect': {
        gesture.current = w;
        gesture.target = blockAt(event, gesture.from);
        host.setDraft({ from: gesture.from, to: w, target: gesture.target });
        break;
      }
      case 'draw': {
        const last = gesture.points.length;
        const lx = gesture.points[last - 2]!;
        const ly = gesture.points[last - 1]!;
        if (Math.hypot(w.x - lx, w.y - ly) * cameraStore.camera.zoom < 1.5) return;
        gesture.points.push(w.x, w.y);
        host.drawPath(gesture.points);
        break;
      }
      case 'create':
        if (Math.hypot(p.x - gesture.startScreen.x, p.y - gesture.startScreen.y) > 4) {
          gesture = { kind: 'marquee', origin: gesture.world, additive: false, base: new Set() };
        }
        break;
      case 'pinch':
        break;
    }
  }

  function onPointerMove(event: PointerEvent) {
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8) cancelPress();
    if (event.pointerType === 'touch' && touches.has(event.pointerId)) {
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (gesture?.kind === 'pinch' && touches.size === 2) {
        const [a, b] = [...touches.values()] as [Point, Point];
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        const mid = local({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
        const zoomed = zoomAt(
          gesture.camera,
          gesture.mid,
          gesture.camera.zoom * (distance / gesture.distance),
        );
        cameraStore.set(panBy(zoomed, mid.x - gesture.mid.x, mid.y - gesture.mid.y));
        return;
      }
    }
    if (!gesture || event.pointerId !== pointerId) return;
    if (gesture.kind === 'draw') {
      const rect = host.viewport()?.getBoundingClientRect();
      if (!rect) return;
      const samples = event.getCoalescedEvents?.();
      const events = samples && samples.length > 0 ? samples : [event];
      let added = false;
      for (const ev of events) {
        const pt = screenToWorld(cameraStore.camera, {
          x: ev.clientX - rect.left,
          y: ev.clientY - rect.top,
        });
        const last = gesture.points.length;
        const lx = gesture.points[last - 2]!;
        const ly = gesture.points[last - 1]!;
        if (Math.hypot(pt.x - lx, pt.y - ly) * cameraStore.camera.zoom < 1.5) continue;
        gesture.points.push(pt.x, pt.y);
        added = true;
      }
      if (added) host.drawPath(gesture.points);
      return;
    }
    lastEvent = event;
    frame ??= requestAnimationFrame(update);
  }

  function cancelDrag() {
    if (gesture?.kind !== 'drag' && gesture?.kind !== 'resize') return;
    const changes: Change[] = [];
    const originals =
      gesture.kind === 'drag' ? gesture.originals : new Map([[gesture.id, gesture.original]]);
    for (const [id, original] of originals) {
      const current = store.getState().placements.get(id);
      if (current && current !== original) changes.push(placementChange(current, original));
    }
    store.preview(changes);
    finish();
  }

  function finish() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    if (pointerId !== null && host.viewport()?.hasPointerCapture(pointerId))
      host.viewport()?.releasePointerCapture(pointerId);
    gesture = null;
    pointerId = null;
    lastEvent = null;
    localPresence.set({ drag: null });
    ui().setGuides([]);
    ui().setMarquee(null);
    host.setDraft(null);
    host.drawPath(null);
    host.viewport()?.classList.remove('is-panning', 'is-dragging');
  }

  function commitInk(points: number[]) {
    const zoom = cameraStore.camera.zoom;
    const simplified = simplifyPoints(points, 0.75 / zoom);
    const width = clamp(2.25 / zoom, 0.5, 24);
    const bounds = inflate(pointsBounds(simplified), width * 2 + 4);
    const recent = lastInk && Date.now() - lastInk.at < 2500 ? lastInk : null;
    const previousBlock = recent ? store.getState().blocks.get(recent.id) : undefined;
    const previousPlacement = recent ? store.getState().placements.get(recent.id) : undefined;
    if (
      previousBlock?.content.kind === 'ink' &&
      previousPlacement &&
      previousBlock.deletedAt === null
    ) {
      const prevRect = placementRect(previousPlacement);
      const near = inflate(prevRect, 120 / zoom);
      if (
        bounds.x < near.x + near.w &&
        bounds.x + bounds.w > near.x &&
        bounds.y < near.y + near.h &&
        bounds.y + bounds.h > near.y
      ) {
        const merged = unionRects([prevRect, bounds])!;
        const shiftX = previousPlacement.x - merged.x;
        const shiftY = previousPlacement.y - merged.y;
        const strokes = [
          ...previousBlock.content.strokes.map((s) => ({
            ...s,
            points: s.points.map((v, i) => v + (i % 2 === 0 ? shiftX : shiftY)),
          })),
          {
            points: simplified.map((v, i) => v - (i % 2 === 0 ? merged.x : merged.y)),
            width,
            color: 'ink' as const,
          },
        ];
        const nextBlock = {
          ...previousBlock,
          content: { ...previousBlock.content, strokes },
          updatedAt: Date.now(),
        };
        store.commit(
          'draw',
          [
            { kind: 'block', id: previousBlock.id, before: previousBlock, after: nextBlock },
            placementChange(previousPlacement, {
              ...previousPlacement,
              x: merged.x,
              y: merged.y,
              w: merged.w,
              h: merged.h,
            }),
          ],
          { coalesceKey: `ink:${previousBlock.id}` },
        );
        lastInk = { id: previousBlock.id, at: Date.now() };
        return;
      }
    }
    const content = {
      kind: 'ink' as const,
      strokes: [
        {
          points: simplified.map((v, i) => v - (i % 2 === 0 ? bounds.x : bounds.y)),
          width,
          color: 'ink' as const,
        },
      ],
    };
    const id = commands.create(
      { content, w: Math.max(8, bounds.w), h: Math.max(8, bounds.h) },
      { anchor: { x: bounds.x, y: bounds.y } },
      'draw',
    );
    lastInk = { id, at: Date.now() };
  }

  function onPointerUp(event: PointerEvent) {
    cancelPress();
    touches.delete(event.pointerId);
    if (gesture?.kind === 'pinch') {
      if (touches.size < 2) finish();
      return;
    }
    if (!gesture || event.pointerId !== pointerId) return;
    if (frame !== null) {
      cancelAnimationFrame(frame);
      lastEvent = event;
      update();
    }
    const current = gesture;
    switch (current.kind) {
      case 'drag':
        if (current.moved) {
          const next = new Map<BlockId, Point>();
          for (const id of current.ids) {
            const p = store.getState().placements.get(id);
            if (p) next.set(id, { x: p.x, y: p.y });
          }
          commands.movePlacements(next, current.originals);
          ui().announce(tr('a11y.moved', { count: next.size }));
        }
        break;
      case 'resize':
        if (current.last) commands.resize(current.id, current.last, current.original);
        break;
      case 'connect':
        if (current.target) commands.connect(current.from, current.target);
        break;
      case 'draw':
        if (current.points.length >= 4) commitInk(current.points);
        break;
      case 'create':
        actions.createText({ x: current.world.x - 18, y: current.world.y - 22 });
        break;
      default:
        break;
    }
    finish();
  }

  function onKeyDown(event: KeyboardEvent): boolean {
    if (event.key === 'Escape' && gesture) {
      if (gesture.kind === 'drag' || gesture.kind === 'resize') cancelDrag();
      else finish();
      return true;
    }
    return false;
  }

  function onWheel(event: WheelEvent) {
    const target = event.target as HTMLElement;
    if (
      !event.ctrlKey &&
      !event.metaKey &&
      target.closest('[data-editing="true"] .cm-scroller, [data-scroll-inside]')
    ) {
      const scroller = target.closest<HTMLElement>('.cm-scroller, [data-scroll-inside]');
      if (scroller && scroller.scrollHeight > scroller.clientHeight) return;
    }
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? cameraStore.viewport.h : 1;
    let dx = event.deltaX * unit;
    let dy = event.deltaY * unit;
    if (event.ctrlKey || event.metaKey) {
      const factor = Math.exp(-clamp(dy, -60, 60) * 0.0085);
      cameraStore.set(zoomAt(cameraStore.camera, local(event), cameraStore.camera.zoom * factor));
      return;
    }
    if (event.shiftKey && dx === 0) {
      dx = dy;
      dy = 0;
    }
    cameraStore.set(panBy(cameraStore.camera, -dx, -dy));
  }

  let gestureZoom = 1;
  function onGestureStart(event: Event) {
    event.preventDefault();
    gestureZoom = cameraStore.camera.zoom;
  }
  function onGestureChange(event: Event) {
    event.preventDefault();
    const e = event as Event & { scale: number; clientX: number; clientY: number };
    cameraStore.set(zoomAt(cameraStore.camera, local(e), gestureZoom * e.scale));
  }

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel: (event: PointerEvent) => {
      cancelPress();
      touches.delete(event.pointerId);
      if (gesture?.kind === 'drag' || gesture?.kind === 'resize') cancelDrag();
      else finish();
    },
    onKeyDown,
    onWheel,
    onGestureStart,
    onGestureChange,
    takeHandleDoubleClick(): { id: BlockId; handle: ResizeHandle } | null {
      const hit = lastHandle && performance.now() - lastHandle.at < 600 ? lastHandle : null;
      lastHandle = null;
      return hit;
    },
    get active() {
      return gesture !== null;
    },
  };
}
