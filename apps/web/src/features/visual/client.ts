import type { Change, DocumentStore } from '@omnory/application';
import type { AssetId, BlockId } from '@omnory/domain';
import { packVectors, type PackedVectors, type SemanticHit, unpackVectors } from '@omnory/search';
import type { VectorStore } from '../semantic/client';
import { forgetModels } from '../semantic/model-fetch';
import { modelsBase, SEMANTIC_BASE } from '../semantic/protocol';
import {
  VISUAL_IMAGE_MODEL,
  VISUAL_MODEL_ID,
  VISUAL_TEXT_MODEL,
  type VectorEntry,
  type VisualRequest,
  type VisualResponse,
} from './protocol';

interface AssetReader {
  bytes(id: AssetId): Promise<Uint8Array | null>;
}

interface StoredVectors {
  model: string;
  packed: PackedVectors;
}

type VisualPhase = 'off' | 'checking' | 'missing' | 'loading' | 'ready' | 'failed';

export interface VisualStatus {
  phase: VisualPhase;
  loaded: number;
  total: number;
  indexed: number;
  pending: number;
  reason: string | null;
}

const OFF: VisualStatus = {
  phase: 'off',
  loaded: 0,
  total: 0,
  indexed: 0,
  pending: 0,
  reason: null,
};
const SAVE_DELAY = 5000;
const MAX_IMAGE_BYTES = 30_000_000;

export function weakDevice(): boolean {
  const nav = globalThis.navigator as Navigator & { deviceMemory?: number };
  return (nav?.deviceMemory ?? 8) < 4 || (nav?.hardwareConcurrency ?? 8) <= 2;
}

export async function visualModelAvailable(base = SEMANTIC_BASE): Promise<boolean> {
  const check = async (path: string) => {
    try {
      const response = await fetch(`${modelsBase(base)}${path}`, {
        method: 'HEAD',
        cache: 'no-store',
      });
      return response.ok && !(response.headers.get('content-type') ?? '').includes('text/html');
    } catch {
      return false;
    }
  };
  const results = await Promise.all([
    check(`${VISUAL_TEXT_MODEL}/2_Dense/model.safetensors`),
    check(`${VISUAL_IMAGE_MODEL}/preprocessor_config.json`),
  ]);
  return results.every(Boolean);
}

export async function removeVisualCache(): Promise<void> {
  await forgetModels(
    (url) =>
      url.includes(`/models/${VISUAL_TEXT_MODEL}/`) ||
      url.includes(`/models/${VISUAL_IMAGE_MODEL}/`),
  );
}

export class VisualClient {
  private worker: Worker | null = null;
  private store: DocumentStore | null = null;
  private assets: AssetReader | null = null;
  private vectors: VectorStore | null = null;
  private dispose: (() => void) | null = null;
  private status: VisualStatus = OFF;
  private readonly listeners = new Set<() => void>();
  private readonly queue = new Map<string, string>();
  private readonly known = new Map<string, string>();
  private readonly waiting = new Map<number, (hits: SemanticHit[] | null) => void>();
  private readonly snapshots = new Map<number, (entries: VectorEntry[]) => void>();
  private generation = 0;
  private seq = 0;
  private idle = false;
  private dirty = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly base = SEMANTIC_BASE) {}

  getStatus = () => this.status;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  async start(
    store: DocumentStore,
    assets: AssetReader,
    vectors: VectorStore | null = null,
  ): Promise<void> {
    this.stop();
    const generation = ++this.generation;
    this.store = store;
    this.assets = assets;
    this.vectors = vectors;
    this.update({ ...OFF, phase: 'checking' });
    if (!(await visualModelAvailable(this.base))) {
      if (generation === this.generation) this.update({ ...OFF, phase: 'missing' });
      return;
    }
    if (generation !== this.generation) return;
    try {
      this.worker = new Worker(new URL('./visual.worker.ts', import.meta.url), {
        type: 'module',
        name: 'omnory-visual',
      });
    } catch {
      this.update({ ...OFF, phase: 'failed', reason: 'worker' });
      return;
    }
    this.worker.onmessage = (event: MessageEvent<VisualResponse>) =>
      void this.receive(event.data, generation);
    this.worker.onerror = () => this.fail('worker');
    this.update({ ...OFF, phase: 'loading' });
    await this.restore(generation);
    if (generation !== this.generation) return;
    for (const block of store.getState().blocks.values())
      if (block.content.kind === 'image') this.enqueue(block.id);
    this.dispose = store.onCommit((changes: readonly Change[], source) => {
      if (source === 'load') {
        this.known.clear();
        this.send({ type: 'clear' });
        for (const block of store.getState().blocks.values())
          if (block.content.kind === 'image') this.enqueue(block.id);
      } else
        for (const change of changes)
          if (
            change.kind === 'block' &&
            (change.before?.content.kind === 'image' || change.after?.content.kind === 'image')
          )
            this.enqueue(change.id);
      if (this.idle) void this.feed(generation);
    });
    this.send({ type: 'init', base: this.base, pace: weakDevice() ? 400 : 40 });
  }

  stop(): void {
    this.generation++;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.dirty = false;
    this.dispose?.();
    this.dispose = null;
    this.store = null;
    this.assets = null;
    this.vectors = null;
    this.queue.clear();
    this.known.clear();
    this.idle = false;
    this.worker?.terminate();
    this.worker = null;
    for (const resolve of this.waiting.values()) resolve(null);
    this.waiting.clear();
    for (const resolve of this.snapshots.values()) resolve([]);
    this.snapshots.clear();
    this.update(OFF);
  }

  query(text: string, limit: number, exclude: readonly string[]): Promise<SemanticHit[] | null> {
    if (this.status.phase !== 'ready' || text.trim().length < 3) return Promise.resolve(null);
    for (const resolve of this.waiting.values()) resolve(null);
    this.waiting.clear();
    const id = ++this.seq;
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.send({ type: 'query', id, text: text.slice(0, 300), limit, exclude: [...exclude] });
    });
  }

  private enqueue(id: string): void {
    const block = this.store?.getState().blocks.get(id as BlockId);
    if (block && block.deletedAt === null && block.content.kind === 'image')
      this.queue.set(id, block.content.assetId);
    else {
      this.queue.delete(id);
      if (this.known.delete(id)) this.send({ type: 'remove', ids: [id] });
    }
    this.update({ ...this.status, pending: this.queue.size });
  }

  private async feed(generation: number): Promise<void> {
    this.idle = false;
    for (const [id, assetId] of this.queue) {
      this.queue.delete(id);
      if (this.known.get(id) === assetId) continue;
      this.known.set(id, assetId);
      const bytes = await this.assets?.bytes(assetId as AssetId).catch(() => null);
      if (generation !== this.generation) return;
      const block = this.store?.getState().blocks.get(id as BlockId);
      if (!bytes || bytes.byteLength > MAX_IMAGE_BYTES || block?.content.kind !== 'image') continue;
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      this.update({ ...this.status, pending: this.queue.size + 1 });
      this.worker?.postMessage(
        {
          type: 'index',
          item: { id, print: assetId, bytes: buffer as ArrayBuffer, mime: block.content.mime },
        } satisfies VisualRequest,
        [buffer as ArrayBuffer],
      );
      return;
    }
    this.idle = true;
    this.update({ ...this.status, pending: 0 });
    this.send({ type: 'skip' });
  }

  private async receive(message: VisualResponse, generation: number): Promise<void> {
    if (generation !== this.generation) return;
    switch (message.type) {
      case 'progress':
        return this.update({ ...this.status, loaded: message.loaded, total: message.total });
      case 'ready':
        return this.update({ ...this.status, phase: 'ready' });
      case 'next':
        return this.feed(generation);
      case 'failed':
        return this.fail(message.reason);
      case 'indexed':
        this.scheduleSave();
        return this.update({ ...this.status, indexed: message.indexed });
      case 'result': {
        const resolve = this.waiting.get(message.id);
        this.waiting.delete(message.id);
        return resolve?.(message.hits);
      }
      case 'snapshot': {
        const resolve = this.snapshots.get(message.id);
        this.snapshots.delete(message.id);
        return resolve?.(message.entries);
      }
    }
  }

  private async restore(generation: number): Promise<void> {
    if (!this.vectors) return;
    try {
      const stored = (await this.vectors.load()) as StoredVectors | undefined;
      if (generation !== this.generation || !stored || stored.model !== VISUAL_MODEL_ID) return;
      const blocks = this.store?.getState().blocks;
      const usable = unpackVectors(stored.packed).filter((entry) => {
        const block = blocks?.get(entry.id as BlockId);
        return block?.deletedAt === null && block.content.kind === 'image';
      });
      for (const entry of usable) this.known.set(entry.id, entry.print);
      if (usable.length) this.send({ type: 'restore', entries: usable });
    } catch {
      /* missing or corrupt cache: rebuild */
    }
  }

  private scheduleSave(): void {
    this.dirty = true;
    if (this.saveTimer || !this.vectors) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.persist();
    }, SAVE_DELAY);
  }

  private async persist(): Promise<void> {
    const vectors = this.vectors;
    const worker = this.worker;
    if (!vectors || !worker || !this.dirty) return;
    this.dirty = false;
    const id = ++this.seq;
    const entries = await new Promise<VectorEntry[]>((resolve) => {
      this.snapshots.set(id, resolve);
      worker.postMessage({ type: 'snapshot', id } satisfies VisualRequest);
    });
    const packed = packVectors(entries);
    if (!packed) return;
    try {
      await vectors.save({ model: VISUAL_MODEL_ID, packed } satisfies StoredVectors);
    } catch {
      this.dirty = true;
    }
  }

  private send(message: VisualRequest): void {
    this.worker?.postMessage(message);
  }

  private fail(reason: string): void {
    this.worker?.terminate();
    this.worker = null;
    this.dispose?.();
    this.dispose = null;
    for (const resolve of this.waiting.values()) resolve(null);
    this.waiting.clear();
    this.update({ ...OFF, phase: 'failed', reason: reason.slice(0, 200) });
  }

  private update(status: VisualStatus): void {
    this.status = status;
    for (const listener of this.listeners) listener();
  }
}
