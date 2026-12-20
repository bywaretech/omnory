import { useLayoutEffect, useRef } from 'react';
import { useServices } from '../../app/services';
import { cameraStore } from '../../state/camera';

export function useCanvasToolbarPosition(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const services = useServices();
  useLayoutEffect(() => {
    const element = ref.current;
    if (!enabled || !element) return;
    let frame: number | null = null;
    let shiftX = 0;
    let shiftY = 0;
    const position = () => {
      frame = null;
      const viewport = element.closest('[role="application"]')?.getBoundingClientRect();
      if (!viewport) return;
      element.style.maxWidth = `${Math.max(120, viewport.width - 16)}px`;
      const box = element.getBoundingClientRect();
      const zoom = cameraStore.camera.zoom;
      const left = box.left - shiftX * zoom;
      const top = box.top - shiftY * zoom;
      const targetX = Math.max(viewport.left + 8, Math.min(left, viewport.right - box.width - 8));
      const below = element.closest('[data-block-id]')?.getBoundingClientRect().bottom ?? top;
      const targetY = Math.max(
        viewport.top + 8,
        Math.min(top < viewport.top + 8 ? below + 8 : top, viewport.bottom - box.height - 8),
      );
      shiftX = (targetX - left) / zoom;
      shiftY = (targetY - top) / zoom;
      element.style.setProperty('--toolbar-x', `${shiftX}px`);
      element.style.setProperty('--toolbar-y', `${shiftY}px`);
    };
    const schedule = () => {
      frame ??= requestAnimationFrame(position);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    const viewport = element.closest('[role="application"]');
    if (viewport) observer.observe(viewport);
    const off = cameraStore.subscribe(schedule);
    const offDocument = services.store.subscribe(schedule);
    position();
    return () => {
      off();
      offDocument();
      observer.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [enabled, services]);
  return ref;
}
