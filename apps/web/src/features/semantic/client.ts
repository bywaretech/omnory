import type { Change, DocumentStore } from '@omnory/application';
import type { BlockId } from '@omnory/domain';
import {
  fingerprint,
  packVectors,
  type PackedVectors,
  semanticText,
  type SemanticHit,
  unpackVectors,
} from '@omnory/search';
import { toSearchDocument } from '../search/client';
import { forgetModels } from './model-fetch';
import {
  modelsBase,
  SEMANTIC_BASE,
  SEMANTIC_CACHE,
  SEMANTIC_MODEL,
  type SemanticDoc,
  type SemanticRequest,
  type SemanticResponse,
} from './protocol';

export interface VectorStore {
  load(): Promise<unknown>;
  save(value: unknown): Promise<void>;
}

interface StoredVectors {
  model: string;
  packed: PackedVectors;
}

const SAVE_DELAY = 4000;

type SemanticPhase = 'off' | 'checking' | 'missing' | 'loading' | 'ready' | 'failed';

interface SemanticStatus {
  phase: SemanticPhase;
  loaded: number;
  total: number;
  indexed: number;
  pending: number;
  reason: string | null;
}

const OFF: SemanticStatus = {
  phase: 'off',
  loaded: 0,
  total: 0,
  indexed: 0,
  pending: 0,
  reason: null,
};

export async function semanticModelAvailable(base = SEMANTIC_BASE): Promise<boolean> {
  try {
    const response = await fetch(`${modelsBase(base)}${SEMANTIC_MODEL}/config.json`, {
      method: 'HEAD',
      cache: 'no-store',
    });
    return response.ok && !(response.headers.get('content-type') ?? '').includes('text/html');
  } catch {
    return false;
  }
}

export async function removeSemanticCache(): Promise<void> {
  try {
    await forgetModels();
    await globalThis.caches?.delete(SEMANTIC_CACHE);
  } catch {
    /* Cache API unavailable: nothing persisted */
  }
}

export class SemanticClient {
  private worker: Worker | null = null;
  private store: DocumentStore | null = null;
  private dispose: (() => void) | null = null;
  private status: SemanticStatus = OFF;
  private seq = 0;
  private readonly waiting = new Map<number, (hits: SemanticHit[] | null) => void>();
  private readonly listeners = new Set<() => void>();
  private queue = new Map<string, SemanticDoc | null>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;
  private vectors: VectorStore | null = null;
  private dirty = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly snapshots = new Map<
    number,
    (entries: { id: string; vector: Float32Array; print: string }[]) => void
  >();

  constructor(private readonly base = SEMANTIC_BASE) {}

  getStatus = () => this.status;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  async start(store: DocumentStore, vectors: VectorStore | null = null): Promise<void> {
    this.stop();
    const generation = ++this.generation;
    this.store = store;
    this.vectors = vectors;
    this.update({ ...OFF, phase: 'checking' });
    if (!(await semanticModelAvailable(this.base))) {
      if (generation === this.generation) this.update({ ...OFF, phase: 'missing' });
      return;
    }
    if (generation !== this.generation) return;
    try {
      this.worker = new Worker(new URL('./semantic.worker.ts', import.meta.url), {
        type: 'module',
        name: 'omnory-semantic',
      });
    } catch {
      this.update({ ...OFF, phase: 'failed', reason: 'worker' });
      return;
    }
    this.worker.onmessage = (event: MessageEvent<SemanticResponse>) => this.receive(event.data);
    this.worker.onerror = () => this.fail('worker');
    this.update({ ...OFF, phase: 'loading' });
    this.send({ type: 'init', base: this.base });
    await this.restore(generation);
    if (generation !== this.generation) return;
    for (const block of store.getState().blocks.values()) this.enqueue(block.id);
    this.flush();
    this.dispose = store.onCommit((changes: readonly Change[], source) => {
      if (source === 'load') {
        this.send({ type: 'clear' });
        for (const block of store.getState().blocks.values()) this.enqueue(block.id);
      } else for (const change of changes) if (change.kind === 'block') this.enqueue(change.id);
      this.schedule();
    });
  }

  stop(): void {
    this.generation++;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.dirty = false;
    this.vectors = null;
    for (const resolve of this.snapshots.values()) resolve([]);
    this.snapshots.clear();
    this.dispose?.();
    this.dispose = null;
    this.store = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.queue.clear();
    this.worker?.terminate();
    this.worker = null;
    for (const resolve of this.waiting.values()) resolve(null);
    this.waiting.clear();
    this.update(OFF);
  }

  query(text: string, limit: number, exclude: readonly string[]): Promise<SemanticHit[] | null> {
    if (this.status.phase !== 'ready' || text.trim().length < 3) return Promise.resolve(null);
    this.flush();
    for (const resolve of this.waiting.values()) resolve(null);
    this.waiting.clear();
    const id = ++this.seq;
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.send({ type: 'query', id, text: text.slice(0, 500), limit, exclude: [...exclude] });
    });
  }

  private enqueue(id: string): void {
    const block = this.store?.getState().blocks.get(id as BlockId);
    const text = block ? semanticText(toSearchDocument(block)) : '';
    this.queue.set(id, text ? { id, text, print: fingerprint(text) } : null);
  }

  private schedule(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), 400);
  }

  private flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.queue.size === 0) return;
    const docs: SemanticDoc[] = [],
      removed: string[] = [];
    for (const [id, doc] of this.queue) {
      if (doc) docs.push(doc);
      else removed.push(id);
    }
    this.queue = new Map();
    if (removed.length) this.send({ type: 'remove', ids: removed });
    if (docs.length) this.send({ type: 'upsert', docs });
  }

  private send(message: SemanticRequest): void {
    this.worker?.postMessage(message);
  }

  private receive(message: SemanticResponse): void {
    switch (message.type) {
      case 'progress':
        return this.update({ ...this.status, loaded: message.loaded, total: message.total });
      case 'ready':
        return this.update({ ...this.status, phase: 'ready' });
      case 'failed':
        return this.fail(message.reason);
      case 'snapshot': {
        const resolve = this.snapshots.get(message.id);
        this.snapshots.delete(message.id);
        resolve?.(message.entries);
        return;
      }
      case 'indexed':
        if (message.pending === 0 && this.status.phase === 'ready') this.scheduleSave();
        return this.update({
          ...this.status,
          indexed: message.indexed,
          pending: message.pending,
        });
      case 'result': {
        const resolve = this.waiting.get(message.id);
        this.waiting.delete(message.id);
        resolve?.(message.hits);
      }
    }
  }

  private async restore(generation: number): Promise<void> {
    if (!this.vectors) return;
    try {
      const stored = (await this.vectors.load()) as StoredVectors | undefined;
      if (generation !== this.generation || !stored || stored.model !== SEMANTIC_MODEL) return;
      const entries = unpackVectors(stored.packed);
      const alive = this.store?.getState().blocks;
      const usable = entries.filter((e) => alive?.get(e.id as BlockId)?.deletedAt === null);
      if (usable.length > 0) this.send({ type: 'restore', entries: usable });
    } catch {
      /* corrupt or missing cache: rebuild from scratch */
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
    const entries = await new Promise<{ id: string; vector: Float32Array; print: string }[]>(
      (resolve) => {
        this.snapshots.set(id, resolve);
        worker.postMessage({ type: 'snapshot', id } satisfies SemanticRequest);
      },
    );
    const packed = packVectors(entries);
    if (!packed) return;
    try {
      await vectors.save({ model: SEMANTIC_MODEL, packed } satisfies StoredVectors);
    } catch {
      this.dirty = true;
    }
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

  private update(status: SemanticStatus): void {
    this.status = status;
    for (const listener of this.listeners) listener();
  }
}
