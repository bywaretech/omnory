import { expect, it, vi } from 'vitest';
import { newAssetId, DomainError } from '@omnory/domain';
import { MemoryVaultRepository } from '@omnory/storage';
import { textContent } from '@omnory/test-fixtures';
import { DocumentStore } from './store';
import { WorkspaceCommands } from './commands';
import { SpatialSync } from './spatial-sync';
import { PersistenceCoordinator } from './persistence';
import { persistCreation } from './persist-creation';

it('atomically creates a derivation after committing its attachment and preserves the source on failure', async () => {
  const store = new DocumentStore();
  const repository = new MemoryVaultRepository();
  const spatial = new SpatialSync(store);
  const commands = new WorkspaceCommands(store, spatial);
  const persistence = new PersistenceCoordinator(store, repository);
  try {
    const original = commands.create(
      { content: textContent('Original') },
      { anchor: { x: 0, y: 0 } },
    );
    await persistence.requireSaved();
    const snapshot = commands.prepareMany([{ content: textContent('Derivação') }], {
      anchor: { x: 350, y: 0 },
      avoidCollisions: true,
    });
    expect(store.getState().blocks.size).toBe(1);
    const asset = {
      meta: {
        id: newAssetId(),
        sha256: 'a'.repeat(64),
        mime: 'text/plain',
        size: 4,
        name: 'test.txt',
        createdAt: 1,
      },
      data: new Blob(['test']),
    };
    repository.failNextWrite = new DomainError('storage.quota');
    await expect(
      persistCreation({ store, repository, persistence }, snapshot, [asset]),
    ).rejects.toMatchObject({ code: 'storage.quota' });
    expect(store.getState().blocks.has(original)).toBe(true);
    expect(store.getState().blocks.size).toBe(1);
    expect(await repository.getAsset(asset.meta.id)).toBeNull();
    await persistCreation({ store, repository, persistence }, snapshot, [asset]);
    expect(store.getState().blocks.size).toBe(2);
    expect((await repository.load()).snapshot.blocks).toHaveLength(2);
    expect(persistence.hasUnsaved).toBe(false);
    store.undo();
    await persistence.requireSaved();
    expect(store.getState().blocks.has(original)).toBe(true);
    expect((await repository.load()).snapshot.blocks).toHaveLength(1);
    store.redo();
    await persistence.requireSaved();
    expect((await repository.load()).snapshot.blocks).toHaveLength(2);
    expect(await (await repository.getAsset(asset.meta.id))?.text()).toBe('test');
  } finally {
    persistence.destroy();
    spatial.destroy();
  }
});

it('does not publish a completed creation after the vault lifetime is canceled', async () => {
  const store = new DocumentStore();
  const repository = new MemoryVaultRepository();
  const spatial = new SpatialSync(store);
  const commands = new WorkspaceCommands(store, spatial);
  const persistence = new PersistenceCoordinator(store, repository);
  const abort = new AbortController();
  const restore = repository.restore.bind(repository);
  let complete!: () => void;
  let start!: () => void;
  const pending = new Promise<void>((resolve) => {
    complete = resolve;
  });
  const entered = new Promise<void>((resolve) => {
    start = resolve;
  });
  vi.spyOn(repository, 'restore').mockImplementation(async (batch) => {
    start();
    await pending;
    await restore(batch);
  });
  try {
    const snapshot = commands.prepareMany([{ content: textContent('Derivação') }], {
      anchor: { x: 0, y: 0 },
    });
    const job = persistCreation({ store, repository, persistence }, snapshot, [], abort.signal);
    await entered;
    abort.abort();
    complete();
    await expect(job).rejects.toMatchObject({ name: 'AbortError' });
    expect(store.getState().blocks.size).toBe(0);
    expect((await repository.load()).snapshot.blocks).toHaveLength(1);
  } finally {
    persistence.destroy();
    spatial.destroy();
  }
});
