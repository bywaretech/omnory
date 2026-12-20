import {
  concatBytes,
  fromUtf8,
  unlockKeyring,
  utf8,
  wipe,
  WrongSecretError,
  type Keyring,
  type WrappedKey,
} from '@omnory/crypto';
import { DomainError } from '@omnory/domain';
import { sealedCodec, type RecordCodec } from './codec';
const MAGIC = utf8('OMNORYLC');
const CONTEXT = 'portable-local-copy-v1';

export function isLocalCopy(bytes: Uint8Array): boolean {
  return bytes.length >= MAGIC.length && MAGIC.every((b, i) => bytes[i] === b);
}

export async function wrapLocalCopy(
  bytes: Uint8Array,
  codec: RecordCodec,
  keyring: Keyring | null,
): Promise<Uint8Array> {
  if (!keyring || !codec.sealed) throw new DomainError('vault.locked');
  const header = utf8(JSON.stringify(keyring));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, header.length);
  const sealed = await codec.encodeBlob(CONTEXT, new Blob([bytes as BlobPart]));
  return concatBytes(MAGIC, length, header, sealed.data as Uint8Array);
}

function validateWrapped(value: unknown): value is WrappedKey {
  if (!value || typeof value !== 'object') return false;
  const k = value as WrappedKey;
  return (
    k.v === 1 &&
    k.kdf === 'argon2id' &&
    typeof k.salt === 'string' &&
    k.salt.length <= 64 &&
    typeof k.sealed === 'string' &&
    k.sealed.length <= 256 &&
    !!k.params &&
    Number.isInteger(k.params.memoryKiB) &&
    k.params.memoryKiB >= 8192 &&
    k.params.memoryKiB <= 262144 &&
    Number.isInteger(k.params.iterations) &&
    k.params.iterations >= 1 &&
    k.params.iterations <= 8 &&
    Number.isInteger(k.params.parallelism) &&
    k.params.parallelism >= 1 &&
    k.params.parallelism <= 8
  );
}

export async function unwrapLocalCopy(bytes: Uint8Array, password?: string): Promise<Uint8Array> {
  if (!isLocalCopy(bytes)) return bytes;
  if (!password) throw new DomainError('backup.passwordRequired');
  if (bytes.length < 12) throw new DomainError('backup.invalid');
  const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(8);
  if (length > 4096 || 12 + length >= bytes.length) throw new DomainError('backup.invalid');
  let keyring: Keyring;
  try {
    keyring = JSON.parse(fromUtf8(bytes.subarray(12, 12 + length))) as Keyring;
  } catch {
    throw new DomainError('backup.invalid');
  }
  if (
    keyring?.v !== 1 ||
    !validateWrapped(keyring.password) ||
    (keyring.recovery !== null && !validateWrapped(keyring.recovery))
  )
    throw new DomainError('backup.invalid');
  let key: Uint8Array | undefined;
  try {
    key = await unlockKeyring(keyring, password, 'password');
    const blob = sealedCodec(key).decodeBlob(
      CONTEXT,
      { data: bytes.subarray(12 + length), sealed: true },
      'application/zip',
    );
    return new Uint8Array(await blob.arrayBuffer());
  } catch (error) {
    if (error instanceof WrongSecretError) throw new DomainError('vault.wrongPassword');
    throw new DomainError('backup.invalid', undefined, { cause: error });
  } finally {
    wipe(key);
  }
}
