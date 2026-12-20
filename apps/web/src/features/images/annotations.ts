import type { ImageAnnotation, ImageAnnotationKind } from '@omnory/domain';

export type AnnotationTool = 'select' | ImageAnnotationKind;
export type ResizeHandle = 'nw' | 'ne' | 'sw' | 'se' | 'start' | 'end';

export interface AnnotationStyle {
  color: string;
  opacity: number;
  thickness: number;
  fill: boolean;
  rounded: boolean;
  shadow: boolean;
  curved: boolean;
  shape: 'rect' | 'ellipse';
}

export const ANNOTATION_COLORS = [
  { hex: '#eab308', key: 'yellow' as const },
  { hex: '#f43f5e', key: 'rose' as const },
  { hex: '#38bdf8', key: 'sky' as const },
  { hex: '#8b5cf6', key: 'violet' as const },
  { hex: '#22c55e', key: 'green' as const },
  { hex: '#ffffff', key: 'white' as const },
] as const;

export const DEFAULT_ANNOTATION_STYLE: AnnotationStyle = {
  color: '#8b5cf6',
  opacity: 0.85,
  thickness: 4,
  fill: true,
  rounded: true,
  shadow: false,
  curved: false,
  shape: 'rect',
};

export function clampUnit(value: number): number {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return Math.round(clamped * 1_000_000) / 1_000_000;
}

export function newAnnotationId(): string {
  return `ann_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function annotationSummary(
  annotation: ImageAnnotation,
  kindLabel: (kind: ImageAnnotationKind) => string,
): string {
  if (annotation.label?.trim()) return annotation.label.trim();
  const base = kindLabel(annotation.kind);
  if (annotation.kind === 'text' && annotation.text?.trim()) {
    return `${base} — ${annotation.text.trim().slice(0, 28)}`;
  }
  if (annotation.kind === 'ocr' && annotation.ocrText?.trim()) {
    return `${base} — ${annotation.ocrText.trim().slice(0, 28)}`;
  }
  return base;
}

export function normalizeRect(x1: number, y1: number, x2: number, y2: number) {
  const x = clampUnit(Math.min(x1, x2));
  const y = clampUnit(Math.min(y1, y2));
  const w = clampUnit(Math.abs(x2 - x1));
  const h = clampUnit(Math.abs(y2 - y1));
  return { x, y, w, h };
}

export function moveAnnotation(
  annotation: ImageAnnotation,
  dx: number,
  dy: number,
): ImageAnnotation {
  if (annotation.kind === 'arrow') {
    const x1 = annotation.x;
    const y1 = annotation.y;
    const x2 = annotation.x2 ?? x1;
    const y2 = annotation.y2 ?? y1;
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    const cdx = Math.max(-minX, Math.min(1 - maxX, dx));
    const cdy = Math.max(-minY, Math.min(1 - maxY, dy));
    return {
      ...annotation,
      x: clampUnit(x1 + cdx),
      y: clampUnit(y1 + cdy),
      x2: clampUnit(x2 + cdx),
      y2: clampUnit(y2 + cdy),
    };
  }
  const w = annotation.w ?? 0;
  const h = annotation.h ?? 0;
  return {
    ...annotation,
    x: clampUnit(Math.min(1 - w, annotation.x + dx)),
    y: clampUnit(Math.min(1 - h, annotation.y + dy)),
  };
}

export function resizeAnnotation(
  annotation: ImageAnnotation,
  handle: ResizeHandle,
  px: number,
  py: number,
): ImageAnnotation {
  const tx = clampUnit(px);
  const ty = clampUnit(py);
  if (annotation.kind === 'arrow') {
    if (handle === 'start') return { ...annotation, x: tx, y: ty };
    if (handle === 'end') return { ...annotation, x2: tx, y2: ty };
    return annotation;
  }
  const left = annotation.x;
  const top = annotation.y;
  const right = clampUnit(left + (annotation.w ?? 0.1));
  const bottom = clampUnit(top + (annotation.h ?? 0.1));
  const minSize = 0.025;
  let nx1 = left;
  let ny1 = top;
  let nx2 = right;
  let ny2 = bottom;
  if (handle === 'nw' || handle === 'sw') nx1 = Math.min(tx, right - minSize);
  if (handle === 'ne' || handle === 'se') nx2 = Math.max(tx, left + minSize);
  if (handle === 'nw' || handle === 'ne') ny1 = Math.min(ty, bottom - minSize);
  if (handle === 'sw' || handle === 'se') ny2 = Math.max(ty, top + minSize);
  return {
    ...annotation,
    x: clampUnit(nx1),
    y: clampUnit(ny1),
    w: clampUnit(nx2 - nx1),
    h: clampUnit(ny2 - ny1),
  };
}

export function curvedArrowControlPoint(x1: number, y1: number, x2: number, y2: number) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const bend = Math.min(len * 0.28, 120);
  return { cx: mx - (dy / len) * bend, cy: my + (dx / len) * bend };
}

export function extractHashtags(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/(?:^|\s)#([\p{L}\p{N}_-]{2,32})/gu)) {
    const tag = match[1]?.toLowerCase();
    if (tag) found.add(tag);
    if (found.size >= 6) break;
  }
  return [...found];
}

export function renderAnnotationsToCanvas(
  ctx: CanvasRenderingContext2D,
  sourceImage: CanvasImageSource,
  annotations: readonly ImageAnnotation[],
  width: number,
  height: number,
) {
  ctx.drawImage(sourceImage, 0, 0, width, height);
  const scale = Math.max(width, height) / 900;

  for (const ann of annotations) {
    if (!ann.visible) continue;
    ctx.save();
    ctx.globalAlpha = ann.opacity;
    const lw = Math.max(1.5, ann.thickness * scale);
    const rx = ann.x * width;
    const ry = ann.y * height;
    const rw = (ann.w ?? 0) * width;
    const rh = (ann.h ?? 0) * height;
    const radius = ann.rounded ? Math.min(12 * scale, rw / 4, rh / 4) : 0;

    if (ann.shadow) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 10 * scale;
      ctx.shadowOffsetY = 3 * scale;
    }

    if (ann.kind === 'blur' && rw > 2 && rh > 2) {
      const pixelSize = Math.max(8, Math.round(12 * scale));
      const sx = Math.max(0, Math.floor(rx));
      const sy = Math.max(0, Math.floor(ry));
      const sw = Math.min(width - sx, Math.ceil(rw));
      const sh = Math.min(height - sy, Math.ceil(rh));
      if (sw > 0 && sh > 0) {
        const temp = document.createElement('canvas');
        temp.width = Math.max(1, Math.floor(sw / pixelSize));
        temp.height = Math.max(1, Math.floor(sh / pixelSize));
        const tctx = temp.getContext('2d');
        if (tctx) {
          tctx.drawImage(ctx.canvas, sx, sy, sw, sh, 0, 0, temp.width, temp.height);
          ctx.imageSmoothingEnabled = false;
          ctx.globalAlpha = 1;
          ctx.drawImage(temp, 0, 0, temp.width, temp.height, sx, sy, sw, sh);
          ctx.imageSmoothingEnabled = true;
        }
      }
      ctx.restore();
      continue;
    }

    if (ann.kind === 'highlight' || ann.kind === 'ocr') {
      ctx.beginPath();
      ctx.roundRect(rx, ry, rw, rh, radius);
      if (ann.fill) {
        ctx.save();
        ctx.globalAlpha = ann.opacity * (ann.kind === 'ocr' ? 0.14 : 0.24);
        ctx.fillStyle = ann.color;
        ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = lw;
      ctx.setLineDash([8 * scale, 5 * scale]);
      ctx.stroke();
    } else if (ann.kind === 'shape') {
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = lw;
      ctx.beginPath();
      if (ann.shape === 'ellipse') {
        ctx.ellipse(rx + rw / 2, ry + rh / 2, rw / 2, rh / 2, 0, 0, Math.PI * 2);
      } else {
        ctx.roundRect(rx, ry, rw, rh, radius);
      }
      if (ann.fill) {
        ctx.save();
        ctx.globalAlpha = ann.opacity * 0.16;
        ctx.fillStyle = ann.color;
        ctx.fill();
        ctx.restore();
      }
      ctx.stroke();
    } else if (ann.kind === 'arrow') {
      const x2 = (ann.x2 ?? ann.x) * width;
      const y2 = (ann.y2 ?? ann.y) * height;
      const cp = ann.curved ? curvedArrowControlPoint(rx, ry, x2, y2) : null;
      const angle = cp ? Math.atan2(y2 - cp.cy, x2 - cp.cx) : Math.atan2(y2 - ry, x2 - rx);
      const head = Math.max(12 * scale, lw * 3.2);
      ctx.strokeStyle = ann.color;
      ctx.fillStyle = ann.color;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      if (cp) ctx.quadraticCurveTo(cp.cx, cp.cy, x2, y2);
      else ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(
        x2 - head * Math.cos(angle - Math.PI / 6),
        y2 - head * Math.sin(angle - Math.PI / 6),
      );
      ctx.lineTo(
        x2 - head * Math.cos(angle + Math.PI / 6),
        y2 - head * Math.sin(angle + Math.PI / 6),
      );
      ctx.closePath();
      ctx.fill();
    } else if (ann.kind === 'text') {
      const text = ann.text?.trim() || 'Nota';
      const fontSize = Math.max(14, Math.round((13 + ann.thickness * 0.7) * scale));
      ctx.font = `600 ${fontSize}px Inter, system-ui, sans-serif`;
      const padX = 12 * scale;
      const padY = 7 * scale;
      const metrics = ctx.measureText(text);
      const bw = metrics.width + padX * 2;
      const bh = fontSize + padY * 2;
      ctx.fillStyle = 'rgba(18, 20, 28, 0.88)';
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = Math.max(1.5, 2 * scale);
      ctx.beginPath();
      ctx.roundRect(rx, ry, bw, bh, ann.rounded ? bh / 2 : 4 * scale);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, rx + padX, ry + bh / 2);
    }

    ctx.restore();
  }
}
