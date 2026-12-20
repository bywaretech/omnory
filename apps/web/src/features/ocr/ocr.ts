import type { Block, BlockId, FileContent, ImageContent } from '@omnory/domain';
import type { Worker as TesseractWorker } from 'tesseract.js';
import type { AppServices } from '../../app/services';
import { isLikelyTextBytes, isTextLikeFile } from '../capture/text-files';
import { isDocxFile } from '../docx/docx-mime';

export interface OcrStatus {
  pending: number;
  current: BlockId | null;
  unavailable: boolean;
}

const ASSET_BASE = '/ocr';

function needsExtraction(block: Block): boolean {
  const content = block.content;
  if (content.kind === 'image') return content.ocr === null;
  return (
    content.kind === 'file' &&
    content.text === null &&
    (content.mime === 'application/pdf' ||
      isDocxFile(content.mime, content.name) ||
      isTextLikeFile(content.name, content.mime))
  );
}

function cleanText(text: string): string {
  return text
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 200_000);
}

export class OcrService {
  private queue: BlockId[] = [];
  private readonly failed = new Set<BlockId>();
  private worker: Promise<TesseractWorker> | null = null;
  private running = false;
  private task: Promise<void> | null = null;
  private disposed = false;
  private readonly abort = new AbortController();
  private current: BlockId | null = null;
  private unavailable = false;
  private status: OcrStatus = { pending: 0, current: null, unavailable: false };
  private readonly listeners = new Set<() => void>();
  private readonly dispose: () => void;
  private idle: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly services: AppServices) {
    this.dispose = services.store.onCommit((changes, source) => {
      if (source === 'load') return this.scanAll();
      for (const change of changes) {
        if (change.kind === 'block' && change.after && needsExtraction(change.after))
          this.enqueue(change.after.id);
      }
    });
    this.scanAll();
  }

  getStatus = (): OcrStatus => this.status;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  recognizeNow(id: BlockId): void {
    this.failed.delete(id);
    this.queue = [id, ...this.queue.filter((q) => q !== id)];
    this.schedule(0);
  }

  async recognizeRegion(image: Blob): Promise<string> {
    if (this.disposed || this.unavailable) throw new Error('OCR unavailable');
    const worker = await this.getWorker();
    const { data } = await worker.recognize(image);
    return cleanText(data.text ?? '');
  }

  async destroy(): Promise<void> {
    this.disposed = true;
    this.abort.abort();
    this.dispose();
    if (this.idle) clearTimeout(this.idle);
    this.queue = [];
    const worker = this.worker;
    this.worker = null;
    if (worker) await worker.then((w) => w.terminate()).catch(() => undefined);
    await this.task;
    this.listeners.clear();
  }

  rescan(): void {
    this.unavailable = false;
    this.scanAll();
  }

  private scanAll(): void {
    for (const block of this.services.store.getState().blocks.values()) {
      if (block.deletedAt === null && needsExtraction(block)) this.enqueue(block.id);
    }
  }

  private enqueue(id: BlockId): void {
    if (this.failed.has(id) || this.queue.includes(id) || this.current === id) return;
    this.queue.push(id);
    this.schedule(1500);
  }

  private schedule(delay: number): void {
    this.emit();
    if (this.running || this.disposed || !this.services.settings.ocrEnabled) return;
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => {
      this.task = this.run().finally(() => {
        this.task = null;
      });
    }, delay);
  }

  private emit(): void {
    this.status = {
      pending: this.queue.length + (this.current ? 1 : 0),
      current: this.current,
      unavailable: this.unavailable,
    };
    for (const listener of this.listeners) listener();
  }

  private getWorker(): Promise<TesseractWorker> {
    this.worker ??= import('tesseract.js').then(({ createWorker }) =>
      createWorker(['por', 'eng'], 1, {
        workerPath: `${ASSET_BASE}/worker.min.js`,
        corePath: `${ASSET_BASE}/core`,
        langPath: `${ASSET_BASE}/lang`,
        workerBlobURL: false,
        gzip: true,
        cacheMethod: 'none',
        logger: () => undefined,
        errorHandler: () => undefined,
      }),
    );
    return this.worker;
  }

  private async extractFile(id: BlockId, content: FileContent): Promise<void> {
    try {
      const bytes = await this.services.assets.bytes(content.assetId);
      if (!bytes) throw new Error('missing');
      if (isDocxFile(content.mime, content.name)) {
        const { extractDocxPlainText } = await import('../docx/docx-parser');
        const extracted = cleanText(extractDocxPlainText(bytes));
        const latest = this.services.store.getState().blocks.get(id);
        if (!this.disposed && latest?.content.kind === 'file') {
          this.services.commands.setDerived(id, { ...latest.content, text: extracted });
        }
        return;
      }
      if (isTextLikeFile(content.name, content.mime)) {
        const extracted = isLikelyTextBytes(bytes)
          ? cleanText(new TextDecoder('utf-8').decode(bytes))
          : '';
        const latest = this.services.store.getState().blocks.get(id);
        if (!this.disposed && latest?.content.kind === 'file') {
          this.services.commands.setDerived(id, { ...latest.content, text: extracted });
        }
        return;
      }
      const { extractPdf } = await import('./pdf');
      const result = await extractPdf(
        bytes,
        async (image) => {
          const worker = await this.getWorker();
          const { data } = await worker.recognize(image);
          return cleanText(data.text ?? '');
        },
        this.abort.signal,
      );
      if (this.disposed) return;
      const preview = result.preview
        ? await this.services.assets.storeDerived(result.preview, `${content.name}.png`)
        : null;
      const latest = this.services.store.getState().blocks.get(id);
      if (!this.disposed && latest?.content.kind === 'file') {
        this.services.commands.setDerived(id, {
          ...latest.content,
          text: result.text,
          preview,
          pdf: {
            pages: result.pages,
            indexedPages: result.indexedPages,
            ocrPages: result.ocrPages,
          },
        });
      }
    } catch {
      const latest = this.services.store.getState().blocks.get(id);
      if (!this.disposed && latest?.content.kind === 'file')
        this.services.commands.setDerived(id, { ...latest.content, text: '' });
    }
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length > 0 && !this.disposed && this.services.settings.ocrEnabled) {
        const id = this.queue.shift()!;
        const block = this.services.store.getState().blocks.get(id);
        if (!block || block.deletedAt !== null || !needsExtraction(block)) continue;
        this.current = id;
        this.emit();
        if (block.content.kind === 'file') {
          await this.extractFile(id, block.content);
          this.current = null;
          this.emit();
          continue;
        }
        if (block.content.kind !== 'image') continue;
        try {
          const raster = await this.services.assets.raster(block.content.assetId, 2000);
          if (!raster) throw new Error('raster');
          const worker = await this.getWorker();
          const { data } = await worker.recognize(
            new Blob([raster.bytes as BlobPart], { type: raster.mime }),
          );
          const latest = this.services.store.getState().blocks.get(id);
          if (!this.disposed && latest?.content.kind === 'image') {
            const content: ImageContent = { ...latest.content, ocr: cleanText(data.text ?? '') };
            this.services.commands.setDerived(id, content);
          }
        } catch {
          this.failed.add(id);
          if (!this.worker || (await this.worker.then(() => false).catch(() => true))) {
            this.unavailable = true;
            this.worker = null;
            this.queue = [];
          }
        }
        this.current = null;
        this.emit();
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    } finally {
      this.running = false;
      this.current = null;
      this.emit();
    }
  }
}
