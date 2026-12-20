import type { Change, DocumentStore } from '@omnory/application';
import { type Block, contentTitle, contentToPlainText, type BlockId } from '@omnory/domain';
import { type SearchDocument, SearchIndex, type SearchResult } from '@omnory/search';
import type { SearchRequest, SearchResponse } from './protocol';

export function toSearchDocument(block: Block): SearchDocument {
  const content = block.content;
  const body = contentToPlainText(content);
  return {
    id: block.id,
    kind: content.kind,
    language: content.kind === 'code' ? content.language : null,
    title: contentTitle(content),
    body: content.kind === 'file' ? (content.text?.replace(/\f/g, '\n\n') ?? '') : body,
    name:
      content.kind === 'file' || content.kind === 'image'
        ? content.name
        : content.kind === 'code'
          ? (content.filename ?? '')
          : '',
    url: content.kind === 'link' ? content.url : '',
    ocr: content.kind === 'image' ? (content.ocr ?? '') : '',
    createdAt: block.createdAt,
    updatedAt: block.updatedAt,
    deleted: block.deletedAt !== null,
  };
}

type Pending = { text: string; limit: number; resolve: (result: SearchResult | null) => void };

export class SearchClient {
  private worker: Worker | null = null;
  private fallback: SearchIndex | null = null;
  private seq = 0;
  private readonly pending = new Map<number, Pending>();
  private queue = new Map<string, SearchDocument | null>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private indexedCount = 0;
  private indexVersion = 0;
  private readonly listeners = new Set<() => void>();
  private dispose: (() => void) | null = null;
  private store: DocumentStore | null = null;

  constructor() {
    try {
      this.worker = new Worker(new URL('./search.worker.ts', import.meta.url), {
        type: 'module',
        name: 'omnory-search',
      });
      this.worker.onmessage = (event: MessageEvent<SearchResponse>) => this.receive(event.data);
      this.worker.onerror = () => this.useFallback();
      this.worker.onmessageerror = () => this.useFallback();
    } catch {
      this.useFallback();
    }
  }

  get version(): number {
    return this.indexVersion;
  }

  get indexed(): number {
    return this.indexedCount;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  attach(store: DocumentStore): void {
    this.dispose?.();
    this.store = store;
    this.send({ type: 'clear' });
    this.enqueueAll(store);
    this.dispose = store.onCommit((changes: readonly Change[], source) => {
      if (source === 'load') {
        this.send({ type: 'clear' });
        this.enqueueAll(store);
        return;
      }
      for (const change of changes) {
        if (change.kind !== 'block') continue;
        const block = store.getState().blocks.get(change.id as BlockId);
        this.queue.set(change.id, block ? toSearchDocument(block) : null);
      }
      this.scheduleFlush();
    });
  }

  detach(): void {
    this.dispose?.();
    this.dispose = null;
    this.store = null;
    this.queue.clear();
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    for (const pending of this.pending.values()) pending.resolve(null);
    this.pending.clear();
    this.send({ type: 'clear' });
  }

  destroy(): void {
    this.detach();
    this.worker?.terminate();
    this.worker = null;
    for (const pending of this.pending.values()) pending.resolve(null);
    this.pending.clear();
  }

  query(text: string, limit = 50): Promise<SearchResult | null> {
    this.flush();
    const id = ++this.seq;
    for (const [key, pending] of this.pending) {
      pending.resolve(null);
      this.pending.delete(key);
    }
    if (this.fallback) return Promise.resolve(this.fallback.search(text, limit));
    return new Promise((resolve) => {
      this.pending.set(id, { text, limit, resolve });
      this.send({ type: 'query', id, text, limit });
    });
  }

  private enqueueAll(store: DocumentStore): void {
    for (const block of store.getState().blocks.values())
      this.queue.set(block.id, toSearchDocument(block));
    this.flush();
  }

  private scheduleFlush(): void {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => this.flush(), 120);
  }

  private flush(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    if (this.queue.size === 0) return;
    const docs: SearchDocument[] = [];
    const removed: string[] = [];
    for (const [id, doc] of this.queue) {
      if (doc) docs.push(doc);
      else removed.push(id);
    }
    this.queue = new Map();
    if (docs.length) this.send({ type: 'upsert', docs });
    if (removed.length) this.send({ type: 'remove', ids: removed });
  }

  private send(message: SearchRequest): void {
    if (this.fallback) {
      if (message.type === 'upsert') for (const doc of message.docs) this.fallback.upsert(doc);
      if (message.type === 'remove') for (const id of message.ids) this.fallback.remove(id);
      if (message.type === 'clear') this.fallback.clear();
      this.indexedCount = this.fallback.size;
      this.indexVersion++;
      for (const listener of this.listeners) listener();
      return;
    }
    this.worker?.postMessage(message);
  }

  private receive(message: SearchResponse): void {
    if (message.type === 'ready') {
      this.indexedCount = message.indexed;
      this.indexVersion++;
      for (const listener of this.listeners) listener();
      return;
    }
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    pending.resolve(message.result);
  }

  private useFallback(): void {
    this.worker?.terminate();
    this.worker = null;
    this.fallback = new SearchIndex();
    if (this.store) this.enqueueAll(this.store);
    for (const pending of this.pending.values())
      pending.resolve(this.fallback.search(pending.text, pending.limit));
    this.pending.clear();
  }
}
