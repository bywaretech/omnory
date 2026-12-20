import { livePlacements, placementRect } from '@omnory/application';
import type { BlockId } from '@omnory/domain';
import { readingOrder } from '@omnory/workspace';
import { matchesShortcut } from '@omnory/ui';
import { useEffect } from 'react';
import { cameraStore } from '../state/camera';
import { useUi } from '../state/ui';
import type { Actions } from './actions';
import { CLIPBOARD_MIME } from './actions';
import type { AppServices } from './services';
import { keyBuffer } from './keyBuffer';
import { tr } from './tr';

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el?.closest) return false;
  return Boolean(el.closest('input, textarea, select, [contenteditable="true"], .cm-editor'));
}

function focusBlock(id: BlockId) {
  requestAnimationFrame(() =>
    document.querySelector<HTMLElement>(`[data-block-id="${id}"]`)?.focus({ preventScroll: true }),
  );
}

export function useGlobalKeys(services: AppServices, actions: Actions, onLock: () => void) {
  useEffect(() => {
    const ui = () => useUi.getState();

    const cycle = (direction: 1 | -1) => {
      const placements = livePlacements(services.store.getState());
      if (placements.length === 0) return;
      const ordered = readingOrder(placements.map((p) => ({ id: p.id, rect: placementRect(p) })));
      const current = [...ui().selection][0];
      const index = current ? ordered.findIndex((o) => o.id === current) : -1;
      const next = ordered[(index + direction + ordered.length) % ordered.length]!;
      ui().select([next.id]);
      const view = cameraStore.visibleRect();
      const r = next.rect;
      if (
        r.x < view.x ||
        r.y < view.y ||
        r.x + r.w > view.x + view.w ||
        r.y + r.h > view.y + view.h
      ) {
        cameraStore.travel(
          {
            ...cameraStore.camera,
            x: r.x + r.w / 2 - cameraStore.viewport.w / 2 / cameraStore.camera.zoom,
            y: r.y + r.h / 2 - cameraStore.viewport.h / 2 / cameraStore.camera.zoom,
          },
          { record: false },
        );
      }
      focusBlock(next.id);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const state = ui();
      const typing = isEditableTarget(event.target);
      const dialogOpen = state.dialog !== null || document.querySelector('dialog[open]') !== null;
      const run = (fn: () => void) => {
        event.preventDefault();
        event.stopPropagation();
        fn();
      };

      if (
        matchesShortcut(event, 'mod+k') &&
        !(typing && state.editingId && document.activeElement?.closest('.ProseMirror'))
      )
        return run(() => state.openDialog({ type: 'search' }));
      if (matchesShortcut(event, 'mod+shift+k') || matchesShortcut(event, 'mod+shift+p'))
        return run(() => state.openDialog({ type: 'palette' }));
      if (matchesShortcut(event, 'mod+s')) return run(() => void actions.checkpoint());
      if (matchesShortcut(event, 'mod+shift+n') || matchesShortcut(event, 'mod+alt+n'))
        return run(() => state.openDialog({ type: 'capture' }));
      if (matchesShortcut(event, 'mod+shift+d') && !typing && actions.selectedIds().length > 0)
        return run(() => state.openDialog({ type: 'due', ids: actions.selectedIds() }));
      if (matchesShortcut(event, 'mod+shift+u') && !typing && actions.selectedIds().length > 0)
        return run(() => actions.togglePin());
      if (matchesShortcut(event, 'mod+shift+e')) {
        return run(() => {
          const ids = actions.selectedIds();
          const selectionText = state.editingId ? state.editSelectionText : '';
          state.openDialog({ type: 'export', ids, selectionText: selectionText || undefined });
        });
      }
      if (matchesShortcut(event, 'mod+,'))
        return run(() => state.openDialog({ type: 'settings', tab: 'general' }));
      if (matchesShortcut(event, 'mod+shift+l') && services.mode.protected) return run(onLock);
      if (matchesShortcut(event, 'mod+\\')) return run(() => state.setFocusMode(!state.focusMode));
      if (matchesShortcut(event, 'mod+i') && !typing)
        return run(() => state.setInspector(!state.inspectorOpen));
      if (matchesShortcut(event, 'mod+o') && !typing)
        return run(() => document.getElementById('omnory-file-input')?.click());
      if (event.key === 'Escape' && state.dialog && !document.querySelector('dialog[open]'))
        return run(state.closeDialog);
      if (dialogOpen || typing) return;
      if (
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        event.key !== 'Escape' &&
        (event.target as HTMLElement | null)?.closest('button, a, summary, [role="button"]')
      )
        return;
      if (state.editingId && !event.metaKey && !event.ctrlKey && !event.altKey) {
        if (event.key === 'Escape')
          return run(() => {
            const pending = keyBuffer.takePending();
            if (pending && state.editingId) actions.appendPlainText(state.editingId, pending);
            actions.stopEditing();
          });
        if (event.key.length === 1 || event.key === 'Enter' || event.key === 'Backspace')
          return run(() => keyBuffer.push(event.key));
        return;
      }

      if (matchesShortcut(event, 'mod+z')) return run(actions.undo);
      if (matchesShortcut(event, 'mod+shift+z') || matchesShortcut(event, 'mod+y'))
        return run(actions.redo);
      if (matchesShortcut(event, 'mod+0') || matchesShortcut(event, 'shift+1'))
        return run(actions.fitAll);
      if (matchesShortcut(event, 'mod+1')) return run(() => actions.zoomTo(1));
      if (
        matchesShortcut(event, 'mod+=') ||
        matchesShortcut(event, 'mod+shift+=') ||
        matchesShortcut(event, 'mod++')
      )
        return run(() => actions.zoomBy(1.25));
      if (matchesShortcut(event, 'mod+-')) return run(() => actions.zoomBy(0.8));
      if (matchesShortcut(event, 'mod+[') || matchesShortcut(event, 'alt+arrowleft'))
        return run(() => cameraStore.back());
      if (matchesShortcut(event, 'mod+a')) return run(actions.selectAll);
      if (matchesShortcut(event, 'mod+d')) return run(() => actions.duplicate());
      if (matchesShortcut(event, 'mod+g') || matchesShortcut(event, 'mod+shift+g'))
        return run(actions.group);
      if (matchesShortcut(event, 'mod+]'))
        return run(() => services.commands.reorder(actions.selectedIds(), 'front'));
      if (matchesShortcut(event, 'mod+shift+['))
        return run(() => services.commands.reorder(actions.selectedIds(), 'back'));

      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const selected = actions.selectedIds();
      switch (event.key) {
        case 'Escape':
          if (state.contextMenu) return run(() => state.setContextMenu(null));
          if (state.tool !== 'select') return run(() => state.setTool('select'));
          if (state.revealReturn && actions.returnFromReveal()) return run(() => undefined);
          if (state.selection.size > 0 || state.selectedConnector) return run(state.clearSelection);
          if (state.focusMode) return run(() => state.setFocusMode(false));
          return;
        case 'Enter':
          if (selected.length === 1 && state.view === 'canvas')
            return run(() => actions.startEditing(selected[0]!));
          return;
        case 'Delete':
        case 'Backspace':
          if (state.selectedConnector)
            return run(() => services.commands.removeConnectors([state.selectedConnector!]));
          if (selected.length > 0) return run(() => actions.trash(selected));
          return;
        case 'Tab':
          if (state.view !== 'canvas') return;
          return run(() => cycle(event.shiftKey ? -1 : 1));
        case 'ArrowUp':
        case 'ArrowDown':
        case 'ArrowLeft':
        case 'ArrowRight': {
          if (selected.length === 0 || state.view !== 'canvas') return;
          const step = event.shiftKey ? 10 : 1;
          const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
          const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
          return run(() => services.commands.nudge(actions.expandGroups(selected), dx, dy));
        }
        case '?':
          return run(() => state.openDialog({ type: 'shortcuts' }));
        default:
          break;
      }
      if (state.view !== 'canvas' || event.shiftKey) return;
      switch (event.key.toLowerCase()) {
        case 'v':
          return run(() => state.setTool('select'));
        case 'h':
          return run(() => state.setTool('hand'));
        case 'p':
          return run(() => state.setTool('pen'));
        case 'a':
          return run(() => state.setTool('connect'));
        case 't':
          return run(() => actions.insert('text'));
        case 'c':
          return run(() => actions.insert('code'));
        case 'l':
          return run(() => actions.insert('checklist'));
        case 'f':
          return run(actions.fitSelection);
        case 's':
          return run(() =>
            actions.selectedIds().length > 0 ? actions.frameSelection() : actions.createFrame(),
          );
        case 'g':
          return run(() => state.setView('graph'));
        default:
          return;
      }
    };

    const onCopy = (event: ClipboardEvent) => {
      if (isEditableTarget(event.target) || ui().editingId || ui().dialog) return;
      const payload = actions.copyPayload();
      if (!payload || !event.clipboardData) return;
      event.preventDefault();
      event.clipboardData.setData('text/plain', payload.text);
      event.clipboardData.setData(CLIPBOARD_MIME, payload.json);
      if (event.type === 'cut') actions.trash();
      else
        ui().toast({
          message: tr('toast.copied', { count: actions.selectedIds().length }),
          duration: 1800,
        });
    };

    const onPaste = (event: ClipboardEvent) => {
      if (isEditableTarget(event.target) || ui().editingId || ui().dialog || !event.clipboardData)
        return;
      event.preventDefault();
      void actions.pasteData(event.clipboardData);
    };

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (services.persistence.hasUnsaved || services.mode.temporary) {
        void services.persistence.flush();
        if (services.mode.temporary && services.store.getState().blocks.size === 0) return;
        event.preventDefault();
      }
    };
    const onHide = () => {
      if (document.visibilityState === 'hidden') void services.persistence.flush();
    };

    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCopy);
    document.addEventListener('paste', onPaste);
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCopy);
      document.removeEventListener('paste', onPaste);
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [services, actions, onLock]);
}

export function useAutoLock(services: AppServices, onLock: (reason: 'idle') => void) {
  useEffect(() => {
    let last = Date.now();
    const bump = () => {
      last = Date.now();
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'pointermove'] as const;
    for (const e of events) window.addEventListener(e, bump, { passive: true });
    const timer = setInterval(() => {
      const minutes = services.settings.autoLockMinutes;
      if (services.mode.protected && minutes > 0 && Date.now() - last > minutes * 60_000)
        onLock('idle');
    }, 15_000);
    return () => {
      for (const e of events) window.removeEventListener(e, bump);
      clearInterval(timer);
    };
  }, [services, onLock]);
}
