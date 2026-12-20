import { clamp, type Point, type Rect, type Size } from './geometry';

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 8;

export const IDENTITY_CAMERA: Camera = { x: 0, y: 0, zoom: 1 };

export function screenToWorld(camera: Camera, p: Point): Point {
  return { x: p.x / camera.zoom + camera.x, y: p.y / camera.zoom + camera.y };
}

export function worldToScreen(camera: Camera, p: Point): Point {
  return { x: (p.x - camera.x) * camera.zoom, y: (p.y - camera.y) * camera.zoom };
}

export function viewportRect(camera: Camera, viewport: Size): Rect {
  return { x: camera.x, y: camera.y, w: viewport.w / camera.zoom, h: viewport.h / camera.zoom };
}

export function zoomAt(camera: Camera, anchor: Point, nextZoom: number): Camera {
  const zoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
  const world = screenToWorld(camera, anchor);
  return { zoom, x: world.x - anchor.x / zoom, y: world.y - anchor.y / zoom };
}

export function panBy(camera: Camera, dxScreen: number, dyScreen: number): Camera {
  return { ...camera, x: camera.x - dxScreen / camera.zoom, y: camera.y - dyScreen / camera.zoom };
}

export function fitRect(target: Rect, viewport: Size, padding = 64, maxZoom = 1.5): Camera {
  const availableW = Math.max(1, viewport.w - padding * 2);
  const availableH = Math.max(1, viewport.h - padding * 2);
  const zoom = clamp(
    Math.min(availableW / Math.max(1, target.w), availableH / Math.max(1, target.h), maxZoom),
    MIN_ZOOM,
    MAX_ZOOM,
  );
  return {
    zoom,
    x: target.x + target.w / 2 - viewport.w / 2 / zoom,
    y: target.y + target.h / 2 - viewport.h / 2 / zoom,
  };
}

export function centerOn(camera: Camera, point: Point, viewport: Size): Camera {
  return {
    ...camera,
    x: point.x - viewport.w / 2 / camera.zoom,
    y: point.y - viewport.h / 2 / camera.zoom,
  };
}

export function revealRect(camera: Camera, target: Rect, viewport: Size, padding = 96): Camera {
  const view = viewportRect(camera, viewport);
  const fits =
    target.w * camera.zoom <= viewport.w - padding * 2 &&
    target.h * camera.zoom <= viewport.h - padding * 2;
  if (!fits) return fitRect(target, viewport, padding, Math.max(camera.zoom, 1));
  const inside =
    target.x >= view.x + padding / camera.zoom &&
    target.y >= view.y + padding / camera.zoom &&
    target.x + target.w <= view.x + view.w - padding / camera.zoom &&
    target.y + target.h <= view.y + view.h - padding / camera.zoom;
  if (inside) return camera;
  return centerOn(camera, { x: target.x + target.w / 2, y: target.y + target.h / 2 }, viewport);
}

export function interpolateCamera(from: Camera, to: Camera, t: number): Camera {
  const zoom = Math.exp(Math.log(from.zoom) + (Math.log(to.zoom) - Math.log(from.zoom)) * t);
  const fromCenter = { x: from.x, y: from.y };
  const toCenter = { x: to.x, y: to.y };
  return {
    zoom,
    x: fromCenter.x + (toCenter.x - fromCenter.x) * t,
    y: fromCenter.y + (toCenter.y - fromCenter.y) * t,
  };
}

export function travelDuration(from: Camera, to: Camera, viewport: Size): number {
  const dx = (to.x - from.x) * from.zoom;
  const dy = (to.y - from.y) * from.zoom;
  const screenDistance = Math.hypot(dx, dy) / Math.max(1, Math.hypot(viewport.w, viewport.h));
  const zoomDelta = Math.abs(Math.log2(to.zoom / from.zoom));
  return Math.round(clamp(220 + (screenDistance + zoomDelta * 0.5) * 160, 220, 420));
}

export const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

export function gridSpacing(zoom: number, base = 24): number {
  let spacing = base;
  while (spacing * zoom < 14) spacing *= 4;
  while (spacing * zoom > 56) spacing /= 4;
  return spacing;
}
