import {
  type Camera,
  easeInOutCubic,
  fitRect,
  interpolateCamera,
  type Rect,
  travelDuration,
  viewportRect,
} from '@omnory/workspace';
import { useSyncExternalStore } from 'react';
import { prefersReducedMotion } from './prefs';

type Listener = () => void;

class CameraStore {
  camera: Camera = { x: -400, y: -260, zoom: 1 };
  viewport = { w: 1200, h: 800 };
  moving = false;
  private readonly listeners = new Set<Listener>();
  private animation: number | null = null;
  private history: Camera[] = [];
  private target: Camera | null = null;

  subscribe = (listener: Listener) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  get = () => this.camera;

  set(next: Camera, options: { keepAnimation?: boolean } = {}): void {
    if (!options.keepAnimation) this.cancel();
    if (!Number.isFinite(next.x) || !Number.isFinite(next.y) || !Number.isFinite(next.zoom)) return;
    this.camera = next;
    for (const listener of this.listeners) listener();
  }

  reset(camera: Camera): void {
    this.history = [];
    this.set(camera);
  }

  setViewport(w: number, h: number): void {
    this.viewport = { w, h };
    for (const listener of this.listeners) listener();
  }

  visibleRect(): Rect {
    return viewportRect(this.camera, this.viewport);
  }

  cancel(): void {
    if (this.animation !== null) cancelAnimationFrame(this.animation);
    this.animation = null;
    this.target = null;
  }

  get destination(): Camera {
    return this.target ?? this.camera;
  }

  pushHistory(): void {
    this.history.push(this.camera);
    if (this.history.length > 30) this.history.shift();
  }

  get canGoBack(): boolean {
    return this.history.length > 0;
  }

  back(): boolean {
    const previous = this.history.pop();
    if (!previous) return false;
    this.travel(previous, { record: false });
    return true;
  }

  travel(target: Camera, options: { record?: boolean } = {}): void {
    if (options.record !== false) this.pushHistory();
    this.cancel();
    const from = this.camera;
    if (prefersReducedMotion()) {
      this.set(target);
      return;
    }
    this.target = target;
    const duration = travelDuration(from, target, this.viewport);
    const started = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - started) / duration);
      this.set(interpolateCamera(from, target, easeInOutCubic(t)), { keepAnimation: true });
      this.animation = t < 1 ? requestAnimationFrame(step) : null;
      if (t >= 1) this.target = null;
    };
    this.animation = requestAnimationFrame(step);
  }

  fit(rect: Rect, options: { record?: boolean; maxZoom?: number } = {}): void {
    this.travel(fitRect(rect, this.viewport, 96, options.maxZoom ?? 1.25), options);
  }
}

export const cameraStore = new CameraStore();

export function useCamera<T>(selector: (camera: Camera) => T): T {
  return useSyncExternalStore(cameraStore.subscribe, () => selector(cameraStore.camera));
}
