import { afterEach, describe, expect, it, vi } from 'vitest';
import { DocumentStore, SpatialSync, WorkspaceCommands } from '@omnory/application';
import { SearchClient } from './client';
import type { SearchResponse } from './protocol';
import { textContent } from '@omnory/test-fixtures';

class BrokenWorker {
  static current: BrokenWorker;
  onmessage: ((event: MessageEvent<SearchResponse>) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() {
    BrokenWorker.current = this;
  }
}

afterEach(() => vi.unstubAllGlobals());

describe('search worker recovery', () => {
  function setup() {
    vi.stubGlobal('Worker', BrokenWorker);
    const store = new DocumentStore();
    const spatial = new SpatialSync(store);
    const commands = new WorkspaceCommands(store, spatial);
    const id = commands.create(
      { content: textContent('Orçamento confidencial') },
      { anchor: { x: 0, y: 0 } },
    );
    const client = new SearchClient();
    client.attach(store);
    return {
      client,
      id,
      cleanup: () => {
        client.destroy();
        spatial.destroy();
      },
    };
  }

  it('completes the in-flight query from the local index when the worker crashes', async () => {
    const { client, id, cleanup } = setup();
    try {
      const result = client.query('orcamento');
      BrokenWorker.current.onerror?.();
      expect((await result)?.hits[0]?.id).toBe(id);
      expect((await client.query('confidencial'))?.hits[0]?.id).toBe(id);
    } finally {
      cleanup();
    }
  });

  it('clears outstanding queries and content when the vault detaches', async () => {
    const { client, cleanup } = setup();
    try {
      const result = client.query('confidencial');
      client.detach();
      expect(await result).toBeNull();
      BrokenWorker.current.onmessageerror?.();
      expect((await client.query('confidencial'))?.hits).toEqual([]);
    } finally {
      cleanup();
    }
  });
  it('publishes an index version for updates even when the item count stays the same', () => {
    const { client, cleanup } = setup();
    try {
      BrokenWorker.current.onmessage?.({
        data: { type: 'ready', indexed: 1 },
      } as MessageEvent<SearchResponse>);
      const before = client.version;
      BrokenWorker.current.onmessage?.({
        data: { type: 'ready', indexed: 1 },
      } as MessageEvent<SearchResponse>);
      expect(client.indexed).toBe(1);
      expect(client.version).toBeGreaterThan(before);
    } finally {
      cleanup();
    }
  });
});
