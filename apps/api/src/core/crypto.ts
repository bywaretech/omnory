import {
  createCipheriv,
  createDecipheriv,
  createHash,
  hkdfSync,
  createHmac,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  type KeyObject,
  randomBytes,
  randomInt,
  sign,
  timingSafeEqual,
  verify,
} from 'node:crypto';
import type { Limits } from '../domain/plans.ts';

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
export const secretToken = () => randomBytes(32).toString('base64url');
export const loginCode = () => randomInt(0, 1_000_000).toString().padStart(6, '0');

export function hmacHex(secret: Buffer, value: string): string {
  return createHmac('sha256', secret).update(value).digest('hex');
}

const HEX = /^(?:[0-9a-f]{2})+$/;

export function equalHex(a: string, b: string): boolean {
  if (a.length !== b.length || !HEX.test(a) || !HEX.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

export interface Entitlement {
  v: 1;
  vault: string;
  plan: string;
  limits: Limits;
  share?: string;
  actor?: string | null;
  iat: number;
  exp: number;
}

export interface SigningKeys {
  privateKey: KeyObject;
  publicKey: KeyObject;
}

export function loadSigningKeys(pem: string | undefined): SigningKeys {
  pem = pem?.replace(/\\n/g, '\n');
  if (!pem) {
    const pair = generateKeyPairSync('ed25519');
    return { privateKey: pair.privateKey, publicKey: pair.publicKey };
  }
  const privateKey = pem.includes('BEGIN')
    ? createPrivateKey(pem)
    : createPrivateKey({ key: Buffer.from(pem.trim(), 'base64'), format: 'der', type: 'pkcs8' });
  if (privateKey.asymmetricKeyType !== 'ed25519') throw new Error('signing key must be Ed25519');
  return { privateKey, publicKey: createPublicKey(privateKey) };
}

export function signEntitlement(key: KeyObject, claims: Entitlement): string {
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signature = sign(null, Buffer.from(body), key).toString('base64url');
  return `${body}.${signature}`;
}

export function verifyEntitlement(
  key: KeyObject,
  token: string,
  vaultId: string,
  now: number,
): Entitlement | null {
  if (token.length > 2048) return null;
  const [body, signature, extra] = token.split('.');
  if (!body || !signature || extra !== undefined) return null;
  try {
    if (!verify(null, Buffer.from(body), key, Buffer.from(signature, 'base64url'))) return null;
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Entitlement;
    if (claims.v !== 1 || claims.vault !== vaultId || claims.exp <= now) return null;
    const l = claims.limits;
    const finite = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0;
    if (
      !finite(l?.storageBytes) ||
      !finite(l?.devices) ||
      !finite(l?.fileBytes) ||
      !finite(l?.retentionDays)
    )
      return null;
    return claims;
  } catch {
    return null;
  }
}

function derivedKey(secret: Buffer, purpose: string): Buffer {
  return Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), `omnory:${purpose}`, 32));
}

export function sealSecret(secret: Buffer, purpose: string, plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', derivedKey(secret, purpose), iv);
  const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64url')}.${body.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}`;
}

export function openSecret(secret: Buffer, purpose: string, sealed: string): string {
  const [version, iv, body, tag] = sealed.split('.');
  if (version !== 'v1' || !iv || !body || !tag) throw new Error('invalid sealed secret');
  const decipher = createDecipheriv(
    'aes-256-gcm',
    derivedKey(secret, purpose),
    Buffer.from(iv, 'base64url'),
  );
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(body, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

export function signToken(
  secret: Buffer,
  purpose: string,
  claims: Record<string, unknown>,
): string {
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return `${body}.${hmacHex(secret, `${purpose}:${body}`)}`;
}

export function readToken<T>(secret: Buffer, purpose: string, token: string): T | null {
  if (typeof token !== 'string' || token.length > 1024) return null;
  const [body, mac, extra] = token.split('.');
  if (!body || !mac || extra !== undefined || !equalHex(mac, hmacHex(secret, `${purpose}:${body}`)))
    return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}
