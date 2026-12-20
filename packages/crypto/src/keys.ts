import { DecryptionError, generateKey, open, randomBytes, seal, wipe } from './aead';
import { fromBase64, toBase64, utf8 } from './encoding';

export interface KdfParams {
  memoryKiB: number;
  iterations: number;
  parallelism: number;
}

export const PASSWORD_KDF: KdfParams = { memoryKiB: 65_536, iterations: 3, parallelism: 1 };
export const RECOVERY_KDF: KdfParams = { memoryKiB: 19_456, iterations: 2, parallelism: 1 };

export interface WrappedKey {
  v: 1;
  kdf: 'argon2id';
  params: KdfParams;
  salt: string;
  sealed: string;
}

export interface Keyring {
  v: 1;
  password: WrappedKey;
  recovery: WrappedKey | null;
  createdAt: number;
}

export class WrongSecretError extends Error {
  constructor() {
    super('wrong secret');
    this.name = 'WrongSecretError';
  }
}

export async function deriveKek(
  secret: string,
  salt: Uint8Array,
  params: KdfParams,
): Promise<Uint8Array> {
  const normalized = secret.normalize('NFC');
  const { argon2id } = await import('hash-wasm');
  return argon2id({
    password: utf8(normalized),
    salt,
    parallelism: params.parallelism,
    iterations: params.iterations,
    memorySize: params.memoryKiB,
    hashLength: 32,
    outputType: 'binary',
  });
}

export async function wrapKey(
  dek: Uint8Array,
  secret: string,
  params: KdfParams,
): Promise<WrappedKey> {
  const salt = randomBytes(16);
  const kek = await deriveKek(secret, salt, params);
  try {
    return {
      v: 1,
      kdf: 'argon2id',
      params,
      salt: toBase64(salt),
      sealed: toBase64(seal(kek, dek, 'dek')),
    };
  } finally {
    wipe(kek);
  }
}

export async function unwrapKey(wrapped: WrappedKey, secret: string): Promise<Uint8Array> {
  const kek = await deriveKek(secret, fromBase64(wrapped.salt), wrapped.params);
  try {
    return open(kek, fromBase64(wrapped.sealed), 'dek');
  } catch (error) {
    if (error instanceof DecryptionError) throw new WrongSecretError();
    throw error;
  } finally {
    wipe(kek);
  }
}

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function generateRecoveryCode(): string {
  const bytes = randomBytes(20);
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out.match(/.{1,4}/g)!.join('-');
}

export function normalizeRecoveryCode(input: string): string {
  const cleaned = input
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  return cleaned.match(/.{1,4}/g)?.join('-') ?? '';
}

export async function createKeyring(
  password: string,
  options: { withRecovery: boolean; params?: KdfParams; recoveryParams?: KdfParams },
): Promise<{ dek: Uint8Array; keyring: Keyring; recoveryCode: string | null }> {
  const dek = generateKey();
  const recoveryCode = options.withRecovery ? generateRecoveryCode() : null;
  const keyring: Keyring = {
    v: 1,
    password: await wrapKey(dek, password, options.params ?? PASSWORD_KDF),
    recovery: recoveryCode
      ? await wrapKey(dek, recoveryCode, options.recoveryParams ?? RECOVERY_KDF)
      : null,
    createdAt: Date.now(),
  };
  return { dek, keyring, recoveryCode };
}

export async function unlockKeyring(
  keyring: Keyring,
  secret: string,
  via: 'password' | 'recovery',
): Promise<Uint8Array> {
  if (via === 'recovery') {
    if (!keyring.recovery) throw new WrongSecretError();
    return unwrapKey(keyring.recovery, normalizeRecoveryCode(secret));
  }
  return unwrapKey(keyring.password, secret);
}

export async function rewrapPassword(
  keyring: Keyring,
  dek: Uint8Array,
  nextPassword: string,
): Promise<Keyring> {
  return { ...keyring, password: await wrapKey(dek, nextPassword, keyring.password.params) };
}
