import { livePlacements } from '@omnory/application';
import { unionRects } from '@omnory/workspace';
import { useEffect, useRef } from 'react';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';
import { cameraStore } from '../../state/camera';

const W = 200;
const H = 130;

export function Minimap() {
  const t = useT();
  const services = useServices();
  const canvas = useRef<HTMLCanvasElement>(null);
  const transform = useRef({ scale: 1, ox: 0, oy: 0 });

  useEffect(() => {
    let frame: number | null = null;
    const draw = () => {
      frame = null;
      const el = canvas.current;
      if (!el) return;
      const ctx = el.getContext('2d')!;
      const dpr = window.devicePixelRatio || 1;
      el.width = W * dpr;
      el.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const placements = livePlacements(services.store.getState());
      const view = cameraStore.visibleRect();
      const bounds = unionRects([
        ...placements.map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h })),
        view,
      ])!;
      const pad = 8;
      const scale = Math.min((W - pad * 2) / bounds.w, (H - pad * 2) / bounds.h);
      const ox = pad - bounds.x * scale + (W - pad * 2 - bounds.w * scale) / 2;
      const oy = pad - bounds.y * scale + (H - pad * 2 - bounds.h * scale) / 2;
      transform.current = { scale, ox, oy };
      const styles = getComputedStyle(el);
      ctx.fillStyle = styles.getPropertyValue('--text-3') || '#888';
      ctx.globalAlpha = 0.55;
      for (const p of placements)
        ctx.fillRect(
          p.x * scale + ox,
          p.y * scale + oy,
          Math.max(1.5, p.w * scale),
          Math.max(1.5, p.h * scale),
        );
      ctx.globalAlpha = 1;
      ctx.strokeStyle = styles.getPropertyValue('--accent') || '#4459c7';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(view.x * scale + ox, view.y * scale + oy, view.w * scale, view.h * scale);
    };
    const schedule = () => {
      frame ??= requestAnimationFrame(draw);
    };
    schedule();
    const a = cameraStore.subscribe(schedule);
    const b = services.store.subscribe(schedule);
    return () => {
      a();
      b();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [services]);

  const navigate = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const { scale, ox, oy } = transform.current;
    const x = (event.clientX - rect.left - ox) / scale;
    const y = (event.clientY - rect.top - oy) / scale;
    const { zoom } = cameraStore.camera;
    cameraStore.set({
      zoom,
      x: x - cameraStore.viewport.w / 2 / zoom,
      y: y - cameraStore.viewport.h / 2 / zoom,
    });
  };

  return (
    <div className="minimap" data-stop-canvas>
      <canvas
        ref={canvas}
        style={{ width: W, height: H }}
        role="img"
        aria-label={t('zoom.minimap')}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          navigate(e);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1) navigate(e);
        }}
      />
    </div>
  );
}
