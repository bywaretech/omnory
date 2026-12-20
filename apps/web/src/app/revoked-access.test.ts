import type { AssetId, Block, BlockId } from '@omnory/domain';
import { MemoryVaultRepository } from '@omnory/storage';
import { describe, expect, it } from 'vitest';
import { purgeRevoked, readRevoked } from './revoked-access';

const block = (id: string): Block =>
  ({
    id: id as BlockId,
    content: { kind: 'text', doc: { type: 'doc', content: [] }, plain: 'segredo' },
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null,
  }) as unknown as Block;

async function sharedRepository() {
  const repository = new MemoryVaultRepository();
  await repository.restore({
    replace: true,
    snapshot: { blocks: [block('b1')], placements: [], connectors: [] },
    revisions: [],
    assets: [
      {
        meta: {
          id: 'a1' as AssetId,
          name: 'foto.png',
          mime: 'image/png',
          size: 3,
          sha256: 'x'.repeat(64),
        } as never,
        data: new Blob(['abc']),
      },
    ],
    meta: {
      sharedAccess: { shareId: 'share-1', role: 'editor' },
      syncIdentity: { syncKey: 'chave-secreta', token: 't' },
      syncState: { cursor: 9 },
      settings: { spaceName: 'Equipe', organizerPlans: [{ id: 'p' }] },
    },
  });
  return repository;
}

describe('revoked shared access', () => {
  it('erases content, attachments, keys and sync state but keeps a stub that explains the loss', async () => {
    const repository = await sharedRepository();
    const revoked = await purgeRevoked(repository, 'Equipe', 1234);
    expect(revoked).toEqual({ shareId: 'share-1', role: 'editor', revokedAt: 1234 });
    const loaded = await repository.load();
    expect(loaded.snapshot.blocks).toEqual([]);
    expect(await repository.listAssets()).toEqual([]);
    expect(await repository.getMeta('syncIdentity')).toBeNull();
    expect(await repository.getMeta('syncState')).toBeNull();
    expect(await repository.getMeta('settings')).toEqual({ spaceName: 'Equipe' });
    expect(readRevoked(await repository.getMeta('sharedAccess'))).toEqual(revoked);
  });

  it('is idempotent, and never touches a workspace that is not a shared one', async () => {
    const repository = await sharedRepository();
    const first = await purgeRevoked(repository, 'Equipe', 1);
    expect(await purgeRevoked(repository, 'Equipe', 99)).toEqual(first);
    const own = new MemoryVaultRepository();
    await own.restore({
      replace: true,
      snapshot: { blocks: [block('mine')], placements: [], connectors: [] },
      revisions: [],
      assets: [],
      meta: {},
    });
    expect(await purgeRevoked(own, 'Meu espaço')).toBeNull();
    expect((await own.load()).snapshot.blocks).toHaveLength(1);
  });

  it('only reports a revocation when a timestamp was recorded', () => {
    expect(readRevoked({ shareId: 's', role: 'viewer' })).toBeNull();
    expect(readRevoked(undefined)).toBeNull();
    expect(readRevoked({ shareId: 's', role: 'viewer', revokedAt: 5 })).toEqual({
      shareId: 's',
      role: 'viewer',
      revokedAt: 5,
    });
  });
});
