import { useEffect } from 'react';
import { cameraStore } from '../../state/camera';
import { useUi } from '../../state/ui';
import { localPresence } from './local';

export function usePresenceFeed(): void {
  useEffect(() => {
    const selection = () => {
      const { selection: selected, editingId } = useUi.getState();
      localPresence.set({ selection: [...selected].slice(0, 60), editing: editingId });
    };
    const view = () => {
      const rect = cameraStore.visibleRect();
      localPresence.set({
        view: {
          x: Math.round(rect.x + rect.w / 2),
          y: Math.round(rect.y + rect.h / 2),
          zoom: Math.round(cameraStore.camera.zoom * 1000) / 1000,
        },
      });
    };
    const hidden = () => {
      if (document.hidden) localPresence.set({ cursor: null, drag: null, pin: null });
    };
    selection();
    view();
    const offUi = useUi.subscribe((s, p) => {
      if (s.selection !== p.selection || s.editingId !== p.editingId) selection();
    });
    const offCamera = cameraStore.subscribe(view);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      offUi();
      offCamera();
      document.removeEventListener('visibilitychange', hidden);
      localPresence.reset();
    };
  }, []);
}
