import type { VaultRepository } from '@omnory/application';
import { sha256Hex } from '@omnory/crypto';
import {
  type AssetId,
  type AssetMeta,
  type BlockContent,
  type CropRect,
  DomainError,
  newAssetId,
} from '@omnory/domain';
import { detectDelimited } from '@omnory/transform';
import {
  fileExtension,
  isLikelyTextBytes,
  isTextLikeFile,
  languageForFilename,
  MAX_INLINE_TEXT_BYTES,
} from '../capture/text-files';

export const MAX_FILE_BYTES = 512 * 1024 * 1024;
const RASTER_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp',
  'image/svg+xml',
]);

function sniffMime(bytes: Uint8Array, declared: string, name = ''): string {
  const b = bytes;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  if (
    b[0] === 0x52 &&
    b[1] === 0x49 &&
    b[2] === 0x46 &&
    b[3] === 0x46 &&
    b[8] === 0x57 &&
    b[9] === 0x45
  )
    return 'image/webp';
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'application/pdf';
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) {
    if (declared.includes('zip') || declared.includes('officedocument')) return declared;
    const lower = name.toLowerCase();
    if (lower.endsWith('.docx'))
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    if (lower.endsWith('.xlsx'))
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    if (lower.endsWith('.pptx'))
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    return 'application/zip';
  }
  return declared || 'application/octet-stream';
}

async function imageSize(blob: Blob): Promise<{ width: number; height: number } | null> {
  try {
    const bitmap = await createImageBitmap(blob);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      return { width: img.naturalWidth || 400, height: img.naturalHeight || 300 };
    } catch {
      return null;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

interface UrlEntry {
  url: Promise<string | null>;
  refs: number;
  failed: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

export class AssetService {
  private readonly urls = new Map<AssetId, UrlEntry>();

  constructor(private readonly repository: VaultRepository) {}

  async importFile(file: File, signal?: AbortSignal): Promise<BlockContent> {
    if (file.size > MAX_FILE_BYTES)
      throw new DomainError('file.tooLarge', {
        name: file.name.slice(0, 120),
        limit: MAX_FILE_BYTES,
      });
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    const mime = sniffMime(bytes.subarray(0, 16), file.type, file.name);
    if (
      !RASTER_MIMES.has(mime) &&
      mime !== 'application/pdf' &&
      !mime.includes('officedocument') &&
      mime !== 'application/zip' &&
      bytes.length <= MAX_INLINE_TEXT_BYTES &&
      isTextLikeFile(file.name, mime) &&
      isLikelyTextBytes(bytes)
    ) {
      const text = new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
      const ext = fileExtension(file.name);
      if (ext === 'csv' || ext === 'tsv') {
        const table = detectDelimited(text);
        if (table && table.rows.length >= 2 && table.rows[0]!.length >= 2) {
          return { kind: 'table', header: true, rows: table.rows };
        }
      }
      return {
        kind: 'code',
        language: languageForFilename(file.name, mime),
        source: text,
        lineNumbers: true,
        filename: file.name.slice(0, 255) || null,
      };
    }
    const sha256 = await sha256Hex(bytes);
    const existing = await this.repository.findAssetBySha(sha256);
    const meta: AssetMeta = existing ?? {
      id: newAssetId(),
      sha256,
      size: bytes.length,
      mime,
      name: file.name.slice(0, 255) || 'arquivo',
      createdAt: Date.now(),
    };
    const blob = new Blob([bytes as BlobPart], { type: mime });
    if (!existing) await this.repository.putAsset(meta, blob);
    if (RASTER_MIMES.has(mime)) {
      const size = await imageSize(blob);
      if (size) {
        return {
          kind: 'image',
          assetId: meta.id,
          name: meta.name,
          mime,
          alt: '',
          width: size.width,
          height: size.height,
          ocr: null,
          crop: null,
        };
      }
    }
    return {
      kind: 'file',
      assetId: meta.id,
      name: file.name.slice(0, 255) || meta.name,
      mime,
      size: meta.size,
      sha256,
      text: null,
      preview: null,
    };
  }

  async prepareDerived(
    blob: Blob,
    name: string,
  ): Promise<{ meta: AssetMeta; data: Blob; exists: boolean }> {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const sha256 = await sha256Hex(bytes);
    const existing = await this.repository.findAssetBySha(sha256);
    return {
      exists: existing !== null,
      data: blob,
      meta: existing ?? {
        id: newAssetId(),
        sha256,
        size: bytes.length,
        mime: blob.type || 'application/octet-stream',
        name,
        createdAt: Date.now(),
      },
    };
  }

  async storeDerived(blob: Blob, name: string): Promise<AssetId> {
    const asset = await this.prepareDerived(blob, name);
    if (!asset.exists) await this.repository.putAsset(asset.meta, asset.data);
    return asset.meta.id;
  }

  acquireUrl(id: AssetId): Promise<string | null> {
    const entry = this.urls.get(id);
    if (entry) {
      clearTimeout(entry.timer);
      entry.refs++;
      if (entry.failed) this.loadUrl(id, entry);
      return entry.url;
    }
    const created: UrlEntry = { url: Promise.resolve(null), refs: 1, failed: false };
    this.loadUrl(id, created);
    this.urls.set(id, created);
    return created.url;
  }

  private loadUrl(id: AssetId, entry: UrlEntry): void {
    const url = this.repository
      .getAsset(id)
      .then((blob) => (blob ? URL.createObjectURL(blob) : null))
      .catch(() => null);
    entry.url = url;
    entry.failed = false;
    void url.then((value) => {
      if (value === null && entry.url === url) entry.failed = true;
    });
  }

  releaseUrl(id: AssetId): void {
    const entry = this.urls.get(id);
    if (!entry) return;
    entry.refs--;
    if (entry.refs > 0) return;
    entry.timer = setTimeout(() => {
      this.urls.delete(id);
      void entry.url.then((url) => url && URL.revokeObjectURL(url));
    }, 20_000);
  }

  async bytes(id: AssetId): Promise<Uint8Array | null> {
    const blob = await this.repository.getAsset(id);
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  }

  async raster(
    id: AssetId,
    maxSide = 2400,
    crop: CropRect | null = null,
  ): Promise<{
    bytes: Uint8Array;
    mime: 'image/png' | 'image/jpeg';
    width: number;
    height: number;
  } | null> {
    const blob = await this.repository.getAsset(id);
    if (!blob) return null;
    try {
      const bitmap = await createImageBitmap(blob);
      const sx = crop ? Math.round(crop.x * bitmap.width) : 0;
      const sy = crop ? Math.round(crop.y * bitmap.height) : 0;
      const sw = Math.max(1, crop ? Math.round(crop.w * bitmap.width) : bitmap.width);
      const sh = Math.max(1, crop ? Math.round(crop.h * bitmap.height) : bitmap.height);
      const scale = Math.min(1, maxSide / Math.max(sw, sh));
      const width = Math.max(1, Math.round(sw * scale));
      const height = Math.max(1, Math.round(sh * scale));
      if (!crop && scale === 1 && (blob.type === 'image/png' || blob.type === 'image/jpeg')) {
        bitmap.close();
        return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type, width, height };
      }
      const canvas = new OffscreenCanvas(width, height);
      canvas.getContext('2d')!.drawImage(bitmap, sx, sy, sw, sh, 0, 0, width, height);
      bitmap.close();
      const png = await canvas.convertToBlob({ type: 'image/png' });
      return { bytes: new Uint8Array(await png.arrayBuffer()), mime: 'image/png', width, height };
    } catch {
      return null;
    }
  }

  async dataUrl(id: AssetId, crop: CropRect | null = null): Promise<string | null> {
    const raster = await this.raster(id, 2000, crop);
    if (!raster) return null;
    let binary = '';
    for (let i = 0; i < raster.bytes.length; i += 0x8000)
      binary += String.fromCharCode(...raster.bytes.subarray(i, i + 0x8000));
    return `data:${raster.mime};base64,${btoa(binary)}`;
  }

  meta(id: AssetId): Promise<AssetMeta | null> {
    return this.repository.getAssetMeta(id);
  }

  clear(): void {
    for (const entry of this.urls.values()) {
      clearTimeout(entry.timer);
      void entry.url.then((url) => url && URL.revokeObjectURL(url));
    }
    this.urls.clear();
  }
}
