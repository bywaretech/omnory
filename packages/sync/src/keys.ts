import { fromBase64, fromUtf8, open, seal, toBase64, toHex, utf8 } from '@omnory/crypto';

export interface SyncIdentity {
  serverUrl: string;
  vaultId: string;
  deviceId: string;
  token: string;
  syncKey: string;
  shareId?: string;
  role?: 'viewer' | 'editor';
  guest?: boolean;
}

export class SyncKeys {
  private hmac: Promise<CryptoKey>;
  private readonly key: Uint8Array;

  constructor(syncKey: string) {
    this.key = fromBase64(syncKey);
    if (this.key.length !== 32) throw new RangeError('invalid sync key');
    this.hmac = globalThis.crypto.subtle.importKey(
      'raw',
      this.key as BufferSource,
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
  }

  async label(value: string): Promise<string> {
    const mac = await globalThis.crypto.subtle.sign(
      'HMAC',
      await this.hmac,
      utf8(value) as BufferSource,
    );
    return toHex(new Uint8Array(mac));
  }

  entityKey(kind: string, id: string): Promise<string> {
    return this.label(`entity:${kind}:${id}`);
  }

  blobKey(sha256: string): Promise<string> {
    return this.label(`blob:${sha256}`);
  }

  sealJson(context: string, value: unknown): string {
    return toBase64(seal(this.key, utf8(JSON.stringify(value)), `sync:${context}`));
  }

  openJson(context: string, ct: string): unknown {
    return JSON.parse(fromUtf8(open(this.key, fromBase64(ct), `sync:${context}`)));
  }

  sealBytes(context: string, bytes: Uint8Array): Uint8Array {
    return seal(this.key, bytes, `sync-blob:${context}`);
  }

  openBytes(context: string, bytes: Uint8Array): Uint8Array {
    return open(this.key, bytes, `sync-blob:${context}`);
  }
}

export function generateSyncKey(): string {
  return toBase64(globalThis.crypto.getRandomValues(new Uint8Array(32)));
}

const PREFIX = 'omnory-sync:';

export interface PairingCode {
  vaultId: string;
  inviteId: string;
  secret: string;
  syncKey: string;
}

export function encodePairingCode(code: PairingCode): string {
  const json = JSON.stringify({
    v: code.vaultId,
    i: code.inviteId,
    s: code.secret,
    k: code.syncKey,
  });
  return PREFIX + toBase64(utf8(json)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodePairingCode(input: string): PairingCode | null {
  const raw = input.trim().replace(/\s+/g, '');
  if (!raw.startsWith(PREFIX)) return null;
  try {
    const body = raw.slice(PREFIX.length).replace(/-/g, '+').replace(/_/g, '/');
    const padded = body + '='.repeat((4 - (body.length % 4)) % 4);
    const parsed = JSON.parse(fromUtf8(fromBase64(padded))) as Record<string, unknown>;
    const ok = (v: unknown, max: number) =>
      typeof v === 'string' && v.length > 0 && v.length <= max;
    if (
      !ok(parsed['v'], 36) ||
      !ok(parsed['i'], 36) ||
      !ok(parsed['s'], 64) ||
      !ok(parsed['k'], 64)
    )
      return null;
    return {
      vaultId: parsed['v'] as string,
      inviteId: parsed['i'] as string,
      secret: parsed['s'] as string,
      syncKey: parsed['k'] as string,
    };
  } catch {
    return null;
  }
}

const RECOVERY_PREFIX = 'omnory-recovery:';

export interface RecoveryCode {
  vaultId: string;
  syncKey: string;
}

const toUrlBase64 = (text: string) =>
  toBase64(utf8(text)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function encodeRecoveryCode(code: RecoveryCode): string {
  return RECOVERY_PREFIX + toUrlBase64(JSON.stringify({ v: code.vaultId, k: code.syncKey }));
}

export function decodeRecoveryCode(input: string): RecoveryCode | null {
  const raw = input.trim().replace(/\s+/g, '');
  if (!raw.startsWith(RECOVERY_PREFIX)) return null;
  try {
    const body = raw.slice(RECOVERY_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/');
    const parsed = JSON.parse(
      fromUtf8(fromBase64(body + '='.repeat((4 - (body.length % 4)) % 4))),
    ) as Record<string, unknown>;
    const vaultId = parsed['v'];
    const syncKey = parsed['k'];
    if (typeof vaultId !== 'string' || !/^[0-9a-f-]{36}$/.test(vaultId)) return null;
    if (typeof syncKey !== 'string' || fromBase64(syncKey).length !== 32) return null;
    return { vaultId, syncKey };
  } catch {
    return null;
  }
}
