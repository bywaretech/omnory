import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { concatBytes, utf8 } from './encoding';

export const KEY_BYTES = 32;
const NONCE_BYTES = 24;
const FORMAT_VERSION = 1;

export class DecryptionError extends Error {
  constructor() {
    super('decryption failed');
    this.name = 'DecryptionError';
  }
}

export function randomBytes(length: number): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(length));
}

export function generateKey(): Uint8Array {
  return randomBytes(KEY_BYTES);
}

export function seal(key: Uint8Array, plaintext: Uint8Array, context: string): Uint8Array {
  assertKey(key);
  const nonce = randomBytes(NONCE_BYTES);
  const aad = utf8(`omnory:v${FORMAT_VERSION}:${context}`);
  const ciphertext = xchacha20poly1305(key, nonce, aad).encrypt(plaintext);
  return concatBytes(Uint8Array.of(FORMAT_VERSION), nonce, ciphertext);
}

export function open(key: Uint8Array, sealed: Uint8Array, context: string): Uint8Array {
  assertKey(key);
  if (sealed.length < 1 + NONCE_BYTES + 16 || sealed[0] !== FORMAT_VERSION)
    throw new DecryptionError();
  const nonce = sealed.subarray(1, 1 + NONCE_BYTES);
  const aad = utf8(`omnory:v${FORMAT_VERSION}:${context}`);
  try {
    return xchacha20poly1305(key, nonce, aad).decrypt(sealed.subarray(1 + NONCE_BYTES));
  } catch {
    throw new DecryptionError();
  }
}

export function wipe(bytes: Uint8Array | null | undefined): void {
  bytes?.fill(0);
}

function assertKey(key: Uint8Array): void {
  if (key.length !== KEY_BYTES) throw new RangeError('invalid key length');
}
