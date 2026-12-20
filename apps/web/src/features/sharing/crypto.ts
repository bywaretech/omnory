import {
  deriveKek,
  fromBase64,
  open,
  PASSWORD_KDF,
  randomBytes,
  seal,
  sha256Hex,
  toBase64,
  utf8,
  wipe,
} from '@omnory/crypto';
export async function shareSecret(password: string, salt: string) {
  if (password.length < 12 || password.length > 256 || fromBase64(salt).length !== 16)
    throw new Error('share_password');
  const key = await deriveKek(password, fromBase64(salt), PASSWORD_KDF);
  const proof = await sha256Hex(new Uint8Array([...key, ...utf8('omnory-share-auth-v1')]));
  return { key, proof };
}
export async function protectShare(syncKey: string, password: string) {
  const salt = toBase64(randomBytes(16));
  const { key, proof } = await shareSecret(password, salt);
  try {
    return {
      salt,
      proof,
      wrappedKey: toBase64(seal(key, fromBase64(syncKey), 'workspace-share-v1')),
    };
  } finally {
    wipe(key);
  }
}
export function unlockShare(key: Uint8Array, wrapped: string): string {
  const syncKey = toBase64(open(key, fromBase64(wrapped), 'workspace-share-v1'));
  if (fromBase64(syncKey).length !== 32) throw new Error('share_password');
  return syncKey;
}
