import {
  createKeyring,
  type Keyring,
  rewrapPassword,
  unlockKeyring,
  WrongSecretError,
  wipe,
} from '@omnory/crypto';
import type { Platform } from '@omnory/platform';
import { plainCodec, sealedCodec, type PersistentVaultRepository } from '@omnory/storage';
import type { AppServices } from './services';

export const MIN_PASSWORD = 10;

const KEY_CHECK = 'vaultKeyCheck';

export async function unlockVault(
  repository: PersistentVaultRepository,
  keyring: Keyring,
  secret: string,
  via: 'password' | 'recovery',
  remember?: (dek: Uint8Array) => Promise<void>,
): Promise<boolean> {
  try {
    const dek = await unlockKeyring(keyring, secret, via);
    repository.useCodec(sealedCodec(dek));
    if (remember) await remember(dek.slice());
    return true;
  } catch (error) {
    if (error instanceof WrongSecretError) return false;
    throw error;
  }
}

export async function enableProtection(
  services: AppServices,
  password: string,
  withRecovery: boolean,
): Promise<string | null> {
  const repository = services.mode.persistent;
  if (!repository) throw new Error('protection requires persistent storage');
  await services.persistence.flush();
  services.persistence.pause();
  const { dek, keyring, recoveryCode } = await createKeyring(password, { withRecovery });
  try {
    await repository.reencode(sealedCodec(dek), keyring);
    services.mode.protected = true;
    services.localCopy.markDirty();
  } finally {
    services.persistence.resume();
  }
  return recoveryCode;
}

export async function disableProtection(services: AppServices, password: string): Promise<boolean> {
  const repository = services.mode.persistent;
  if (!repository) return false;
  await services.platform.vaultKeys?.forget(services.workspaceId).catch(() => undefined);
  const keyring = (await repository.system()).keyring;
  if (!keyring) return true;
  try {
    const dek = await unlockKeyring(keyring, password, 'password');
    wipe(dek);
  } catch (error) {
    if (error instanceof WrongSecretError) return false;
    throw error;
  }
  await services.persistence.flush();
  services.persistence.pause();
  try {
    await repository.reencode(plainCodec, null);
    services.mode.protected = false;
    services.localCopy.markDirty();
  } finally {
    services.persistence.resume();
  }
  return true;
}

export async function changePassword(
  services: AppServices,
  current: string,
  next: string,
): Promise<boolean> {
  const repository = services.mode.persistent;
  if (!repository) return false;
  const keyring = (await repository.system()).keyring;
  if (!keyring) return false;
  try {
    const dek = await unlockKeyring(keyring, current, 'password');
    await repository.setKeyring(await rewrapPassword(keyring, dek, next));
    wipe(dek);
    services.localCopy.markDirty();
    return true;
  } catch (error) {
    if (error instanceof WrongSecretError) return false;
    throw error;
  }
}

export function keychainRemember(
  platform: Platform,
  workspace: string,
  repository: PersistentVaultRepository,
): ((dek: Uint8Array) => Promise<void>) | undefined {
  const keys = platform.vaultKeys;
  if (!keys) return undefined;
  return async (dek) => {
    try {
      await repository.setMeta(KEY_CHECK, crypto.randomUUID());
      await keys.store(workspace, dek);
    } finally {
      wipe(dek);
    }
  };
}

export async function unlockWithKeychain(
  platform: Platform,
  workspace: string,
  repository: PersistentVaultRepository,
): Promise<boolean> {
  const keys = platform.vaultKeys;
  if (!keys) return false;
  const dek = await keys.load(workspace).catch(() => null);
  if (!dek) return false;
  repository.useCodec(sealedCodec(dek));
  try {
    if (typeof (await repository.getMeta(KEY_CHECK)) === 'string') return true;
  } catch {
    /* sealed with another key */
  }
  repository.lock();
  await keys.forget(workspace).catch(() => undefined);
  return false;
}

export async function forgetKeychain(services: AppServices): Promise<void> {
  await services.platform.vaultKeys?.forget(services.workspaceId);
  if (services.mode.protected) await services.repository.setMeta(KEY_CHECK, null);
}
