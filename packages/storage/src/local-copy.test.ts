import { createKeyring, utf8 } from '@omnory/crypto';
import { DomainError } from '@omnory/domain';
import { describe, expect, it } from 'vitest';
import { sealedCodec } from './codec';
import { isLocalCopy, unwrapLocalCopy, wrapLocalCopy } from './local-copy';

describe('portable local copies', () => {
  it('recovers with the vault password without any browser data and rejects tampering', async () => {
    const { dek, keyring } = await createKeyring('minha senha segura', {
      withRecovery: false,
      params: { memoryKiB: 8192, iterations: 1, parallelism: 1 },
    });
    const original = utf8('backup contents');
    const copy = await wrapLocalCopy(original, sealedCodec(dek), keyring);
    expect(isLocalCopy(copy)).toBe(true);
    expect(new TextDecoder().decode(copy)).not.toContain('backup contents');
    expect(await unwrapLocalCopy(copy, 'minha senha segura')).toEqual(original);
    await expect(unwrapLocalCopy(copy)).rejects.toSatisfy(
      (e) => e instanceof DomainError && e.code === 'backup.passwordRequired',
    );
    await expect(unwrapLocalCopy(copy, 'wrong')).rejects.toSatisfy(
      (e) => e instanceof DomainError && e.code === 'vault.wrongPassword',
    );
    const changed = copy.slice();
    changed[changed.length - 1]! ^= 1;
    await expect(unwrapLocalCopy(changed, 'minha senha segura')).rejects.toThrow();
  });
  it('refuses oversized KDF parameters before allocating memory', async () => {
    const { dek, keyring } = await createKeyring('password', {
      withRecovery: false,
      params: { memoryKiB: 8192, iterations: 1, parallelism: 1 },
    });
    keyring.password.params.memoryKiB = 1_000_000_000;
    const copy = await wrapLocalCopy(utf8('x'), sealedCodec(dek), keyring);
    await expect(unwrapLocalCopy(copy, 'password')).rejects.toSatisfy(
      (e) => e instanceof DomainError && e.code === 'backup.invalid',
    );
    await expect(unwrapLocalCopy(utf8('OMNORYLC'), 'password')).rejects.toThrow();
  });
});
