import { afterEach, describe, expect, it, vi } from 'vitest';
import { DocumentStore, SpatialSync, WorkspaceCommands } from '@omnory/application';
import { textContent } from '@omnory/test-fixtures';
import { SemanticClient, semanticModelAvailable } from './client';
import type { SemanticRequest, SemanticResponse } from './protocol';

class FakeWorker {
  static current: FakeWorker;
  onmessage: ((event: MessageEvent<SemanticResponse>) => void) | null = null;
  onerror: (() => void) | null = null;
  readonly sent: SemanticRequest[] = [];
  terminated = false;
  constructor() {
    FakeWorker.current = this;
  }
  postMessage(message: SemanticRequest) {
    this.sent.push(message);
  }
  terminate() {
    this.terminated = true;
  }
  emit(data: SemanticResponse) {
    this.onmessage?.({ data } as MessageEvent<SemanticResponse>);
  }
}

const respond = (init: ResponseInit) =>
  vi.fn(async () => new Response(null, init)) as unknown as typeof fetch;

afterEach(() => vi.unstubAllGlobals());

describe('semantic client', () => {
  it('treats an SPA fallback page or network failure as a missing model', async () => {
    vi.stubGlobal('fetch', respond({ status: 200, headers: { 'content-type': 'text/html' } }));
    expect(await semanticModelAvailable()).toBe(false);
    vi.stubGlobal('fetch', respond({ status: 404 }));
    expect(await semanticModelAvailable()).toBe(false);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('offline'))),
    );
    expect(await semanticModelAvailable()).toBe(false);
    vi.stubGlobal(
      'fetch',
      respond({ status: 200, headers: { 'content-type': 'application/json' } }),
    );
    expect(await semanticModelAvailable()).toBe(true);
  });

  it('never starts a worker when the model is missing', async () => {
    vi.stubGlobal('fetch', respond({ status: 404 }));
    vi.stubGlobal('Worker', FakeWorker);
    FakeWorker.current = undefined as unknown as FakeWorker;
    const client = new SemanticClient();
    await client.start(new DocumentStore());
    expect(client.getStatus().phase).toBe('missing');
    expect(FakeWorker.current).toBeUndefined();
  });

  it('indexes content incrementally, drops removed items and resolves stale queries as null', async () => {
    vi.stubGlobal(
      'fetch',
      respond({ status: 200, headers: { 'content-type': 'application/json' } }),
    );
    vi.stubGlobal('Worker', FakeWorker);
    const store = new DocumentStore();
    const commands = new WorkspaceCommands(store, new SpatialSync(store));
    const kept = commands.create(
      { content: textContent('Receita de bolo de chocolate') },
      { anchor: { x: 0, y: 0 } },
    );
    const client = new SemanticClient();
    await client.start(store);
    const worker = FakeWorker.current;
    expect(worker.sent[0]).toEqual({ type: 'init', base: '/semantic/' });
    const upsert = worker.sent.find((m) => m.type === 'upsert');
    expect(upsert?.type === 'upsert' && upsert.docs.map((d) => d.id)).toEqual([kept]);
    expect(await client.query('doce', 5, [])).toBeNull();
    worker.emit({ type: 'ready' });
    const stale = client.query('sobremesa', 5, []);
    const fresh = client.query('sobremesa doce', 5, [kept]);
    expect(await stale).toBeNull();
    const last = worker.sent.at(-1);
    expect(last).toMatchObject({ type: 'query', text: 'sobremesa doce', exclude: [kept] });
    worker.emit({
      type: 'result',
      id: (last as { id: number }).id,
      hits: [{ id: 'x', score: 0.9 }],
    });
    expect(await fresh).toEqual([{ id: 'x', score: 0.9 }]);
    commands.trash([kept]);
    client.query('flush now', 1, []);
    expect(worker.sent.some((m) => m.type === 'remove' && m.ids.includes(kept))).toBe(true);
    client.stop();
    expect(worker.terminated).toBe(true);
    expect(client.getStatus().phase).toBe('off');
  });

  it('a worker failure stops indexing and reports the reason', async () => {
    vi.stubGlobal(
      'fetch',
      respond({ status: 200, headers: { 'content-type': 'application/json' } }),
    );
    vi.stubGlobal('Worker', FakeWorker);
    const client = new SemanticClient();
    await client.start(new DocumentStore());
    FakeWorker.current.emit({ type: 'failed', reason: 'no wasm' });
    expect(client.getStatus()).toMatchObject({ phase: 'failed', reason: 'no wasm' });
    expect(FakeWorker.current.terminated).toBe(true);
  });
});
