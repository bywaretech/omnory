import 'fake-indexeddb/auto';
import { createKeyring } from '@omnory/crypto';
import type { Platform, VaultKeychain } from '@omnory/platform';
import { IdbVaultRepository, sealedCodec } from '@omnory/storage';
import { describe, expect, it } from 'vitest';
import { keychainRemember, unlockVault, unlockWithKeychain } from './vault';

const FAST = { memoryKiB: 8192, iterations: 1, parallelism: 1 };

function fakeKeychain() {
  const saved = new Map<string, Uint8Array>();
  const keys: VaultKeychain = {
    store: async (workspace, key) => void saved.set(workspace, key.slice()),
    load: async (workspace) => saved.get(workspace)?.slice() ?? null,
    forget: async (workspace) => void saved.delete(workspace),
  };
  return { saved, platform: { vaultKeys: keys } as unknown as Platform };
}

async function protectedVault(name: string) {
  const repository = await IdbVaultRepository.open(name);
  const { dek, keyring } = await createKeyring('senha-forte-123', {
    withRecovery: false,
    params: FAST,
  });
  await repository.reencode(sealedCodec(dek), keyring);
  await repository.setMeta('settings', { spaceName: 'Cofre' });
  repository.lock();
  return { repository, keyring };
}

describe('system keychain unlock', () => {
  it('remembers the key only when asked and reopens without the password', async () => {
    const { saved, platform } = fakeKeychain();
    const { repository, keyring } = await protectedVault('vault-keychain-a');
    expect(await unlockWithKeychain(platform, 'default', repository)).toBe(false);

    expect(await unlockVault(repository, keyring, 'senha-forte-123', 'password')).toBe(true);
    expect(saved.size).toBe(0);
    repository.lock();

    const remember = keychainRemember(platform, 'default', repository);
    expect(await unlockVault(repository, keyring, 'senha-forte-123', 'password', remember)).toBe(
      true,
    );
    expect(saved.get('default')?.length).toBe(32);
    repository.lock();
    expect(repository.isSealed).toBe(false);

    expect(await unlockWithKeychain(platform, 'default', repository)).toBe(true);
    expect(await repository.getMeta('settings')).toEqual({ spaceName: 'Cofre' });
  });

  it('discards a stale or foreign key and stays locked', async () => {
    const { saved, platform } = fakeKeychain();
    const { repository, keyring } = await protectedVault('vault-keychain-b');
    await unlockVault(
      repository,
      keyring,
      'senha-forte-123',
      'password',
      keychainRemember(platform, 'default', repository),
    );
    repository.lock();
    saved.set('default', new Uint8Array(32).fill(7));
    expect(await unlockWithKeychain(platform, 'default', repository)).toBe(false);
    expect(saved.has('default')).toBe(false);
    expect(repository.isSealed).toBe(false);
    expect(await unlockWithKeychain(platform, 'default', repository)).toBe(false);
  });

  it('does nothing on platforms without a keychain', async () => {
    const { repository } = await protectedVault('vault-keychain-c');
    expect(await unlockWithKeychain({} as Platform, 'default', repository)).toBe(false);
    expect(keychainRemember({} as Platform, 'default', repository)).toBeUndefined();
  });
});
