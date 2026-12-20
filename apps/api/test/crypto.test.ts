import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { loadSigningKeys, signEntitlement, verifyEntitlement } from '../src/core/crypto.ts';

const limits = { storageBytes: 10, devices: 1, fileBytes: 5, retentionDays: 1 };
const claims = (exp: number) => ({ v: 1 as const, vault: 'v1', plan: 'free', limits, iat: 0, exp });

describe('entitlement signing', () => {
  const pair = generateKeyPairSync('ed25519');
  const pem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const der = pair.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');

  it('loads Ed25519 keys as PEM, escaped single-line PEM or base64 DER', () => {
    for (const input of [pem, pem.replace(/\n/g, '\\n'), der]) {
      const keys = loadSigningKeys(input);
      expect(
        verifyEntitlement(keys.publicKey, signEntitlement(keys.privateKey, claims(100)), 'v1', 50),
      ).toMatchObject({
        plan: 'free',
      });
    }
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
      type: 'pkcs8',
      format: 'pem',
    });
    expect(() => loadSigningKeys(rsa.toString())).toThrow('Ed25519');
  });

  it('rejects expired, wrong-vault, tampered and foreign-key tokens', () => {
    const keys = loadSigningKeys(pem);
    const token = signEntitlement(keys.privateKey, claims(100));
    expect(verifyEntitlement(keys.publicKey, token, 'v1', 100)).toBeNull();
    expect(verifyEntitlement(keys.publicKey, token, 'v2', 50)).toBeNull();
    const [body, sig] = token.split('.');
    const forged = Buffer.from(
      JSON.stringify({ ...claims(100), limits: { ...limits, storageBytes: 1e12 } }),
    ).toString('base64url');
    expect(verifyEntitlement(keys.publicKey, `${forged}.${sig}`, 'v1', 50)).toBeNull();
    expect(verifyEntitlement(keys.publicKey, `${body}.${sig}.x`, 'v1', 50)).toBeNull();
    expect(verifyEntitlement(loadSigningKeys(undefined).publicKey, token, 'v1', 50)).toBeNull();
  });
});

describe('hex comparison', () => {
  it('rejects malformed or padded hex instead of silently truncating it', async () => {
    const { equalHex } = await import('../src/core/crypto.ts');
    expect(equalHex('abcd', 'abcd')).toBe(true);
    expect(equalHex('abcd', 'abcdx')).toBe(false);
    expect(equalHex('abcdx', 'abcdx')).toBe(false);
    expect(equalHex('ABCD', 'abcd')).toBe(false);
    expect(equalHex('', '')).toBe(false);
  });
});
