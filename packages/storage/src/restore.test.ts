import 'fake-indexeddb/auto';
import type { VaultRepository, VaultRestoreBatch } from '@omnory/application';
import { createKeyring } from '@omnory/crypto';
import { DomainError, newAssetId, newRevisionId } from '@omnory/domain';
import { makeBlock, makePlacement, textContent } from '@omnory/test-fixtures';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sealedCodec } from './codec';
import { IdbVaultRepository } from './idb-repository';
import { MemoryVaultRepository } from './memory-repository';

function batch(text: string, replace = true): VaultRestoreBatch {
  const block = makeBlock(textContent(text));
  const assetId = newAssetId();
  return {
    replace,
    snapshot: { blocks: [block], placements: [makePlacement(block, 120, 240)], connectors: [] },
    revisions: [
      {
        id: newRevisionId(),
        blockId: block.id,
        content: textContent(`${text} anterior`),
        createdAt: 1,
      },
    ],
    assets: [
      {
        meta: {
          id: assetId,
          name: `${text}.txt`,
          mime: 'text/plain',
          sha256: 'a'.repeat(64),
          size: 5,
          createdAt: 1,
        },
        data: new Blob(['dados']),
      },
    ],
    meta: {
      settings: {
        spaceName: text,
        collections: [{ id: 'collection', name: 'Coleção', query: text }],
      },
    },
  };
}

afterEach(() => vi.restoreAllMocks());

for (const adapter of ['memory', 'indexeddb'] as const) {
  describe(`atomic restore: ${adapter}`, () => {
    async function open(): Promise<VaultRepository> {
      return adapter === 'memory'
        ? new MemoryVaultRepository()
        : IdbVaultRepository.open(`restore-${crypto.randomUUID()}`);
    }
    it('commits content, assets, revisions and settings together and keeps device credentials', async () => {
      const repo = await open();
      try {
        const old = batch('Antigo');
        await repo.restore(old);
        await repo.setMeta('syncIdentity', { token: 'device-only' });
        const incoming = batch('Restaurado');
        await repo.restore(incoming);
        expect((await repo.load()).snapshot).toEqual(incoming.snapshot);
        expect(await repo.getAsset(old.assets[0]!.meta.id)).toBeNull();
        expect(await (await repo.getAsset(incoming.assets[0]!.meta.id))?.text()).toBe('dados');
        expect(await repo.listRevisions(incoming.snapshot.blocks[0]!.id)).toEqual(
          incoming.revisions,
        );
        expect(await repo.listRevisions(old.snapshot.blocks[0]!.id)).toEqual([]);
        expect(await repo.getMeta('settings')).toEqual(incoming.meta['settings']);
        expect(await repo.getMeta('syncIdentity')).toEqual({ token: 'device-only' });
      } finally {
        if (repo instanceof IdbVaultRepository) repo.close();
      }
    });

    it('aborts the entire replacement on a duplicate ID, preserving the previous vault', async () => {
      const repo = await open();
      try {
        const old = batch('Original');
        await repo.restore(old);
        const invalid = batch('Inválido');
        invalid.snapshot.blocks.push(invalid.snapshot.blocks[0]!);
        await expect(repo.restore(invalid)).rejects.toThrow();
        expect((await repo.load()).snapshot).toEqual(old.snapshot);
        expect(await repo.getMeta('settings')).toEqual(old.meta['settings']);
        expect(await (await repo.getAsset(old.assets[0]!.meta.id))?.text()).toBe('dados');
        expect(await repo.listRevisions(old.snapshot.blocks[0]!.id)).toEqual(old.revisions);
      } finally {
        if (repo instanceof IdbVaultRepository) repo.close();
      }
    });

    it('merges new blocks and rejects attachment collisions without changing existing content', async () => {
      const repo = await open();
      try {
        const old = batch('Local');
        await repo.restore(old);
        const added = batch('Novo', false);
        await repo.restore(added);
        const conflicting = batch('Colisão', false);
        conflicting.assets[0]!.meta.id = old.assets[0]!.meta.id;
        conflicting.assets[0]!.meta.sha256 = 'b'.repeat(64);
        await expect(repo.restore(conflicting)).rejects.toMatchObject({ code: 'backup.invalid' });
        expect((await repo.load()).snapshot.blocks.map((b) => b.id).sort()).toEqual(
          [old.snapshot.blocks[0]!.id, added.snapshot.blocks[0]!.id].sort(),
        );
        expect(await repo.getMeta('settings')).toEqual(added.meta['settings']);
      } finally {
        if (repo instanceof IdbVaultRepository) repo.close();
      }
    });
  });
}

it('rolls back previously queued deletions and writes if blob storage runs out of space', async () => {
  const repo = await IdbVaultRepository.open(`restore-quota-${crypto.randomUUID()}`);
  try {
    const old = batch('Local');
    await repo.restore(old);
    const original = IDBObjectStore.prototype.add;
    vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (
      this: IDBObjectStore,
      value: unknown,
      key?: IDBValidKey,
    ) {
      if (this.name === 'assetData') throw new DOMException('full', 'QuotaExceededError');
      return key === undefined ? original.call(this, value) : original.call(this, value, key);
    });
    await expect(repo.restore(batch('Novo'))).rejects.toSatisfy(
      (error: unknown) => error instanceof DomainError && error.code === 'storage.quota',
    );
    expect((await repo.load()).snapshot).toEqual(old.snapshot);
    expect(await repo.getMeta('settings')).toEqual(old.meta['settings']);
    expect(await repo.listRevisions(old.snapshot.blocks[0]!.id)).toEqual(old.revisions);
    expect(await (await repo.getAsset(old.assets[0]!.meta.id))?.text()).toBe('dados');
  } finally {
    repo.close();
  }
});

it('restores a protected vault using the existing key and leaves no restored plaintext at rest', async () => {
  const name = `restore-sealed-${crypto.randomUUID()}`;
  const repo = await IdbVaultRepository.open(name);
  try {
    const { dek, keyring } = await createKeyring('senha forte', {
      withRecovery: false,
      params: { memoryKiB: 8192, iterations: 1, parallelism: 1 },
    });
    await repo.reencode(sealedCodec(dek), keyring);
    const incoming = batch('confidencial');
    await repo.restore(incoming);
    expect((await repo.system()).keyring).toEqual(keyring);
    repo.lock();
    expect((await repo.load()).snapshot.blocks).toEqual([]);
    repo.useCodec(sealedCodec(dek));
    expect((await repo.load()).snapshot).toEqual(incoming.snapshot);
    expect(await (await repo.getAsset(incoming.assets[0]!.meta.id))?.text()).toBe('dados');
  } finally {
    repo.close();
  }
});

it('repairs a missing attachment payload during merge without changing its local metadata', async () => {
  const name = `restore-repair-${crypto.randomUUID()}`;
  const repo = await IdbVaultRepository.open(name);
  try {
    const old = batch('Local');
    await repo.restore(old);
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('assetData', 'readwrite');
        tx.objectStore('assetData').delete(old.assets[0]!.meta.id);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error);
        };
      };
    });
    expect(await repo.getAsset(old.assets[0]!.meta.id)).toBeNull();
    await repo.restore({
      replace: false,
      snapshot: { blocks: [], placements: [], connectors: [] },
      revisions: [],
      assets: [{ ...old.assets[0]!, meta: { ...old.assets[0]!.meta, name: 'nome do backup.txt' } }],
      meta: {},
    });
    expect(await (await repo.getAsset(old.assets[0]!.meta.id))?.text()).toBe('dados');
    expect((await repo.getAssetMeta(old.assets[0]!.meta.id))?.name).toBe('Local.txt');
  } finally {
    repo.close();
  }
});
