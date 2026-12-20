import {
  DocumentStore,
  PersistenceCoordinator,
  SpatialSync,
  WorkspaceCommands,
} from '@omnory/application';
import { ApiError } from '@omnory/api-client';
import { sha256Hex, utf8 } from '@omnory/crypto';
import { newAssetId } from '@omnory/domain';
import { MemoryVaultRepository } from '@omnory/storage';
import { textContent } from '@omnory/test-fixtures';
import { describe, expect, it } from 'vitest';
import { emptySyncState, SyncEngine, type SyncState, type SyncEngineDeps } from './engine';
import { generateSyncKey, SyncKeys } from './keys';
import type { RemoteOp, SyncTransport } from './transport';

class Transport implements SyncTransport {
  ops: RemoteOp[] = [];
  blobs = new Map<string, Uint8Array>();
  missing = false;
  async push(ops: readonly { key: string; ct: string }[]) {
    for (const op of ops) this.ops.push({ ...op, seq: this.ops.length + 1 });
    return this.ops.length;
  }
  async pull(since: number) {
    return { ops: this.ops.filter((op) => op.seq > since), more: false, cursor: this.ops.length };
  }
  async putBlob(key: string, bytes: Uint8Array) {
    this.blobs.set(key, bytes);
  }
  async getBlob(key: string) {
    return this.missing ? null : (this.blobs.get(key) ?? null);
  }
  async retain() {}
}
async function device(
  transport: Transport,
  key: string,
  id: string,
  repo = new MemoryVaultRepository(),
  workspace?: SyncEngineDeps['workspace'],
) {
  const store = new DocumentStore();
  store.load((await repo.load()).snapshot);
  const commands = new WorkspaceCommands(store, new SpatialSync(store));
  const persistence = new PersistenceCoordinator(store, repo);
  const state = structuredClone((await repo.getMeta<SyncState>('syncState')) ?? emptySyncState());
  const engine = new SyncEngine({
    store,
    repository: repo,
    transport,
    deviceId: id,
    keys: new SyncKeys(key),
    state,
    workspace,
    beforeSync: () => persistence.requireSaved(),
    commitRemote: (batch, next) => repo.write(batch, { syncState: next }),
    saveState: (next) => repo.setMeta('syncState', next),
  });
  return {
    store,
    commands,
    repo,
    state,
    persistence,
    engine,
    close() {
      engine.destroy();
      persistence.destroy();
    },
  };
}

describe('sync local durability', () => {
  it('resends offline edits and deletions after restarting an already synchronized device', async () => {
    const transport = new Transport();
    const key = generateSyncKey();
    const a = await device(transport, key, 'a');
    const id = a.commands.create({ content: textContent('original') }, { anchor: { x: 0, y: 0 } });
    await a.engine.sync();
    a.commands.updateContent(id, textContent('edited offline'));
    await a.persistence.requireSaved();
    a.close();
    const reopened = await device(transport, key, 'a', a.repo);
    await reopened.engine.sync();
    const b = await device(transport, key, 'b');
    await b.engine.sync();
    expect(b.store.getState().blocks.get(id)?.content).toEqual(textContent('edited offline'));
    reopened.store.commit('delete', [
      { kind: 'block', id, before: reopened.store.getState().blocks.get(id)!, after: null },
    ]);
    await reopened.persistence.requireSaved();
    reopened.close();
    const again = await device(transport, key, 'a', a.repo);
    await again.engine.sync();
    await b.engine.sync();
    expect(b.store.getState().blocks.has(id)).toBe(false);
    b.close();
    again.close();
  });
  it('does not advance or publish a page when an attachment is unavailable or local commit fails', async () => {
    const transport = new Transport();
    const key = generateSyncKey();
    const a = await device(transport, key, 'a');
    const assetId = newAssetId();
    const bytes = utf8('always local');
    await a.repo.putAsset(
      {
        id: assetId,
        sha256: await sha256Hex(bytes),
        size: bytes.length,
        mime: 'text/plain',
        name: 'offline.txt',
        createdAt: 1,
      },
      new Blob([bytes as BlobPart]),
    );
    a.commands.create(
      {
        content: {
          kind: 'file',
          assetId,
          name: 'offline.txt',
          mime: 'text/plain',
          size: bytes.length,
          sha256: await sha256Hex(bytes),
          text: null,
          preview: null,
        },
      },
      { anchor: { x: 0, y: 0 } },
    );
    await a.engine.sync();
    const lacking = await device(transport, key, 'c');
    transport.missing = true;
    await lacking.engine.sync();
    expect(lacking.store.getState().blocks.size).toBe(1);
    expect(await lacking.repo.getAsset(assetId)).toBeNull();
    expect(Object.keys(lacking.state.missingAssets ?? {})).toEqual([assetId]);
    transport.missing = false;
    await lacking.engine.sync();
    expect(Object.keys(lacking.state.missingAssets ?? {})).toEqual([assetId]);
    await lacking.engine.sync({ force: true });
    expect(await (await lacking.repo.getAsset(assetId))?.text()).toBe('always local');
    expect(lacking.state.missingAssets).toBeUndefined();
    lacking.close();
    const b = await device(transport, key, 'b');
    b.repo.failNextWrite = new Error('disk full');
    await expect(b.engine.sync()).rejects.toThrow('disk full');
    expect(b.state.cursor).toBe(0);
    expect(b.store.getState().blocks.size).toBe(0);
    await b.engine.sync();
    expect(await (await b.repo.getAsset(assetId))?.text()).toBe('always local');
    b.close();
    a.close();
    transport.blobs.clear();
    const reopened = await device(transport, key, 'b', b.repo);
    expect(await (await reopened.repo.getAsset(assetId))?.text()).toBe('always local');
    expect(reopened.store.getState().blocks.size).toBe(1);
    reopened.close();
  });
});

it('keeps an edit made while a received page is being committed locally', async () => {
  const transport = new Transport();
  const key = generateSyncKey();
  const a = await device(transport, key, 'a');
  const id = a.commands.create({ content: textContent('initial') }, { anchor: { x: 0, y: 0 } });
  await a.engine.sync();
  const b = await device(transport, key, 'b');
  await b.engine.sync();
  a.commands.updateContent(id, textContent('incoming'));
  await a.engine.sync();
  const write = b.repo.write.bind(b.repo);
  let edit = true;
  b.repo.write = async (batch, meta) => {
    if (edit && batch.some((e) => e.kind === 'block' && e.id === id)) {
      edit = false;
      b.commands.updateContent(id, textContent('edited during local commit'));
    }
    await write(batch, meta);
  };
  await b.engine.sync();
  expect(b.store.getState().blocks.get(id)?.content).toEqual(
    textContent('edited during local commit'),
  );
  expect((await b.repo.load()).snapshot.blocks.find((block) => block.id === id)?.content).toEqual(
    textContent('edited during local commit'),
  );
  await a.engine.sync();
  expect(a.store.getState().blocks.get(id)?.content).toEqual(
    textContent('edited during local commit'),
  );
  a.close();
  b.close();
});

it('synchronizes workspace names inside encrypted metadata and restores the name on another device', async () => {
  const transport = new Transport();
  const key = generateSyncKey();
  let aName = 'Trabalho reservado';
  let aAt = 1000;
  let bName = '';
  let bAt = 0;
  const a = await device(transport, key, 'a', undefined, {
    getName: () => aName,
    updatedAt: () => aAt,
    setName: async (name, at) => {
      aName = name;
      aAt = at;
    },
  });
  await a.engine.sync();
  expect(JSON.stringify(transport.ops)).not.toContain('Trabalho reservado');
  const b = await device(transport, key, 'b', undefined, {
    getName: () => bName,
    updatedAt: () => bAt,
    setName: async (name, at) => {
      bName = name;
      bAt = at;
    },
  });
  await b.engine.sync();
  expect(bName).toBe('Trabalho reservado');
  aName = 'Projetos';
  aAt = 2000;
  await a.engine.sync();
  await b.engine.sync();
  expect(bName).toBe('Projetos');
  a.close();
  b.close();
});

it('carries lightweight encrypted preferences with the workspace metadata', async () => {
  const transport = new Transport();
  const key = generateSyncKey();
  let aPrefs: unknown = { organizerPlans: [{ id: 'p1', name: 'Layout secreto' }] };
  let aAt = 1000;
  let bPrefs: unknown = null;
  let bAt = 0;
  const a = await device(transport, key, 'a', undefined, {
    getName: () => 'Casa',
    updatedAt: () => aAt,
    setName: async () => undefined,
    getPrefs: () => aPrefs,
    setPrefs: async (prefs, at) => {
      aPrefs = prefs;
      aAt = at;
    },
  });
  await a.engine.sync();
  expect(JSON.stringify(transport.ops)).not.toContain('Layout secreto');
  const b = await device(transport, key, 'b', undefined, {
    getName: () => 'Casa',
    updatedAt: () => bAt,
    setName: async () => undefined,
    getPrefs: () => bPrefs,
    setPrefs: async (prefs, at) => {
      bPrefs = prefs;
      bAt = at;
    },
  });
  await b.engine.sync();
  expect(bPrefs).toEqual({ organizerPlans: [{ id: 'p1', name: 'Layout secreto' }] });
  aPrefs = { organizerPlans: [] };
  aAt = 3000;
  await a.engine.sync();
  await b.engine.sync();
  expect(bPrefs).toEqual({ organizerPlans: [] });
  a.close();
  b.close();
});

it('keeps syncing when the relay predates attachment verification', async () => {
  const transport = new Transport();
  const key = generateSyncKey();
  const a = await device(transport, key, 'a');
  a.commands.create({ content: textContent('sem anexos') }, { anchor: { x: 0, y: 0 } });
  (transport as unknown as { verify: () => Promise<string[]> }).verify = async () => {
    throw new ApiError(404, 'not_found');
  };
  await expect(a.engine.sync()).resolves.toMatchObject({ pushed: expect.any(Number) });
  expect(a.engine.getStatus().phase).toBe('idle');
  a.close();
});
