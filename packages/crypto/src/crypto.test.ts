import { describe, expect, it } from 'vitest';
import { DecryptionError, generateKey, open, seal } from './aead';
import { utf8 } from './encoding';
import { createKeyring, normalizeRecoveryCode, unlockKeyring, WrongSecretError } from './keys';

const FAST = { memoryKiB: 8192, iterations: 1, parallelism: 1 };

describe('aead', () => {
  it('round-trips and binds context', () => {
    const key = generateKey();
    const sealed = seal(key, utf8('segredo'), 'blocks:1');
    expect(new TextDecoder().decode(open(key, sealed, 'blocks:1'))).toBe('segredo');
    expect(() => open(key, sealed, 'blocks:2')).toThrow(DecryptionError);
  });

  it('detects tampering', () => {
    const key = generateKey();
    const sealed = seal(key, utf8('x'.repeat(64)), 'ctx');
    sealed[40] = sealed[40]! ^ 1;
    expect(() => open(key, sealed, 'ctx')).toThrow(DecryptionError);
  });

  it('uses unique nonces', () => {
    const key = generateKey();
    const a = seal(key, utf8('same'), 'ctx');
    const b = seal(key, utf8('same'), 'ctx');
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
  });
});

describe('keyring', () => {
  it('unlocks with password or recovery code and rejects wrong secrets', async () => {
    const { dek, keyring, recoveryCode } = await createKeyring('correct horse battery', {
      withRecovery: true,
      params: FAST,
      recoveryParams: FAST,
    });
    expect(recoveryCode).toMatch(/^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/);
    expect(await unlockKeyring(keyring, 'correct horse battery', 'password')).toEqual(dek);
    expect(
      await unlockKeyring(keyring, recoveryCode!.toLowerCase().replace(/-/g, ' '), 'recovery'),
    ).toEqual(dek);
    await expect(unlockKeyring(keyring, 'wrong', 'password')).rejects.toBeInstanceOf(
      WrongSecretError,
    );
  });

  it('normalizes ambiguous recovery characters', () => {
    expect(normalizeRecoveryCode('abco-il')).toBe('ABC0-11');
  });
});
