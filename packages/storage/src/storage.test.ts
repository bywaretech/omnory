import 'fake-indexeddb/auto';
import { createKeyring } from '@omnory/crypto';
import { DomainError, SCHEMA_VERSION } from '@omnory/domain';
import { makeBlock, makePlacement, textContent } from '@omnory/test-fixtures';
import { describe, expect, it } from 'vitest';
import { sealedCodec } from './codec';
import { IdbVaultRepository } from './idb-repository';

let counter = 0;
const dbName = () => `test-${Date.now()}-${counter++}`;

describe('IndexedDB repository', () => {
  it('persists and reloads entities', async () => {
    const name = dbName();
    const repo = await IdbVaultRepository.open(name);
    const block = makeBlock(textContent('olá mundo'));
    await repo.write([
      { kind: 'block', id: block.id, value: block },
      { kind: 'placement', id: block.id, value: makePlacement(block, 10, 20) },
    ]);
    repo.close();
    const reopened = await IdbVaultRepository.open(name);
    const loaded = await reopened.load();
    expect(loaded.snapshot.blocks[0]).toEqual(block);
    expect(loaded.snapshot.placements[0]?.x).toBe(10);
    reopened.close();
  });

  it('salvages unknown blocks instead of discarding them', async () => {
    const name = dbName();
    const repo = await IdbVaultRepository.open(name);
    const block = makeBlock(textContent('x'));
    const future = { ...block, content: { kind: 'hologram', payload: [1, 2, 3] } };
    await repo.write([{ kind: 'block', id: block.id, value: future as never }]);
    const loaded = await repo.load();
    expect(loaded.snapshot.blocks[0]?.content.kind).toBe('unknown');
    expect(loaded.snapshot.blocks[0]?.locked).toBe(true);
    repo.close();
  });

  it('encrypts every record at rest when protected', async () => {
    const name = dbName();
    const repo = await IdbVaultRepository.open(name);
    const block = makeBlock(textContent('texto confidencial'));
    await repo.write([{ kind: 'block', id: block.id, value: block }]);
    await repo.putAsset(
      {
        id: block.id as never,
        sha256: 'a'.repeat(64),
        size: 5,
        mime: 'text/plain',
        name: 'nota.txt',
        createdAt: 1,
      },
      new Blob(['dados']),
    );
    await repo.setMeta('recentSearches', ['confidencial']);
    const { dek, keyring } = await createKeyring('senha forte', {
      withRecovery: false,
      params: { memoryKiB: 8192, iterations: 1, parallelism: 1 },
    });
    await repo.reencode(sealedCodec(dek), keyring);
    repo.close();

    const raw = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const dump = async (store: string) =>
      new Promise<unknown[]>((resolve) => {
        const request = raw.transaction(store).objectStore(store).getAll();
        request.onsuccess = () => resolve(request.result);
      });
    const serialized = JSON.stringify(
      await Promise.all(['blocks', 'assets', 'meta'].map(dump)),
      (_, v) => (v instanceof Uint8Array ? Buffer.from(v).toString('latin1') : v),
    );
    expect(serialized).not.toContain('confidencial');
    expect(serialized).not.toContain('nota.txt');
    expect(serialized).not.toContain('a'.repeat(64));
    raw.close();

    const locked = await IdbVaultRepository.open(name);
    expect((await locked.system()).keyring).not.toBeNull();
    const lockedLoad = await locked.load();
    expect(lockedLoad.snapshot.blocks).toHaveLength(0);
    expect(lockedLoad.quarantined).toHaveLength(1);
    locked.useCodec(sealedCodec(dek));
    const unlocked = await locked.load();
    expect(unlocked.snapshot.blocks[0]?.content).toEqual(textContent('texto confidencial'));
    expect(await (await locked.getAsset(block.id as never))?.text()).toBe('dados');
    expect(await locked.getMeta('recentSearches')).toEqual(['confidencial']);
    locked.close();
  });

  it('refuses to open a vault from a future schema', async () => {
    const name = dbName();
    const repo = await IdbVaultRepository.open(name);
    repo.close();
    await new Promise<void>((resolve) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => {
        const tx = request.result.transaction('system', 'readwrite');
        tx.objectStore('system').put(SCHEMA_VERSION + 1, 'schemaVersion');
        tx.oncomplete = () => {
          request.result.close();
          resolve();
        };
      };
    });
    await expect(IdbVaultRepository.open(name)).rejects.toSatisfy(
      (error: unknown) => error instanceof DomainError && error.code === 'storage.futureVersion',
    );
  });
});
