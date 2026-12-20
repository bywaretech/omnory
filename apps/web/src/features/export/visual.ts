import type { Connector } from '@omnory/domain';
import {
  buildScene,
  type ExportItem,
  type FontFamily,
  type Scene,
  type SceneTheme,
} from '@omnory/transform';
import type { AssetService } from '../assets/assets';

const FAMILIES: Record<FontFamily, string> = {
  sans: "'Inter Variable', Inter, system-ui, sans-serif",
  mono: "'JetBrains Mono', ui-monospace, Menlo, monospace",
};

const SCENE_THEMES: Record<'light' | 'dark', SceneTheme> = {
  light: {
    background: '#F7F7F5',
    surface: '#FFFFFF',
    border: '#E1E3E6',
    text: '#202124',
    muted: '#62656D',
    accent: '#4459C7',
    codeBackground: '#F6F6F4',
  },
  dark: {
    background: '#141517',
    surface: '#1C1E21',
    border: '#34373D',
    text: '#F0F1F2',
    muted: '#A9ADB6',
    accent: '#A4B1FF',
    codeBackground: '#18191C',
  },
};

const MAX_PIXELS = 16_000_000;

export async function composeScene(
  items: readonly ExportItem[],
  connectors: readonly Connector[],
  theme: 'light' | 'dark',
): Promise<Scene> {
  await Promise.all([
    document.fonts.load(`400 14px ${FAMILIES.sans}`),
    document.fonts.load(`600 14px ${FAMILIES.sans}`),
    document.fonts.load(`400 12px ${FAMILIES.mono}`),
  ]).catch(() => undefined);
  const ctx = new OffscreenCanvas(1, 1).getContext('2d')!;
  const cache = new Map<string, number>();
  return buildScene(items, connectors, SCENE_THEMES[theme], (text, size, family, weight) => {
    const key = `${weight}|${size}|${family}|${text}`;
    let width = cache.get(key);
    if (width === undefined) {
      ctx.font = `${weight} ${size}px ${FAMILIES[family]}`;
      width = ctx.measureText(text).width;
      if (cache.size < 20_000) cache.set(key, width);
    }
    return width;
  });
}

export async function renderPng(
  scene: Scene,
  assets: AssetService,
  requestedScale: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const scale = Math.min(
    requestedScale,
    Math.sqrt(MAX_PIXELS / Math.max(1, scene.width * scene.height)),
  );
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(scene.width * scale)),
    Math.max(1, Math.round(scene.height * scale)),
  );
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.fillStyle = scene.background;
  ctx.fillRect(0, 0, scene.width, scene.height);
  for (const p of scene.primitives) {
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    if (p.type === 'rect') {
      ctx.beginPath();
      ctx.roundRect(p.x, p.y, p.w, p.h, p.r);
      ctx.fillStyle = p.fill;
      ctx.fill();
      if (p.stroke) {
        ctx.strokeStyle = p.stroke;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    } else if (p.type === 'text') {
      ctx.font = `${p.weight} ${p.size}px ${FAMILIES[p.family]}`;
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
    } else if (p.type === 'path') {
      ctx.save();
      ctx.translate(p.dx, p.dy);
      ctx.strokeStyle = p.stroke;
      ctx.lineWidth = p.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(new Path2D(p.d));
      ctx.restore();
    } else {
      const raster = await assets.raster(
        p.assetId as never,
        Math.ceil(Math.max(p.w, p.h) * scale),
        p.crop,
      );
      if (!raster) continue;
      const bitmap = await createImageBitmap(
        new Blob([raster.bytes as BlobPart], { type: raster.mime }),
      );
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(p.x, p.y, p.w, p.h, p.r);
      ctx.clip();
      const ratio = Math.max(p.w / bitmap.width, p.h / bitmap.height);
      const w = bitmap.width * ratio;
      const h = bitmap.height * ratio;
      ctx.drawImage(bitmap, p.x + (p.w - w) / 2, p.y + (p.h - h) / 2, w, h);
      ctx.restore();
      bitmap.close();
    }
  }
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return new Uint8Array(await blob.arrayBuffer());
}
