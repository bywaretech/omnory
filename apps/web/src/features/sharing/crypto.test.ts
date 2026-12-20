import { describe, expect, it } from 'vitest';
import { protectShare, shareSecret, unlockShare } from './crypto';
import { wipe } from '@omnory/crypto';
describe('shared workspace key protection', () => {
  it('requires the password to open the key and derives separate proof and ciphertext', async () => {
    const syncKey = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
    const wrapped = await protectShare(syncKey, 'Senha muito forte 2026');
    expect(JSON.stringify(wrapped)).not.toContain(syncKey);
    const right = await shareSecret('Senha muito forte 2026', wrapped.salt);
    const wrong = await shareSecret('Senha diferente 2026', wrapped.salt);
    try {
      expect(right.proof).toBe(wrapped.proof);
      expect(wrong.proof).not.toBe(right.proof);
      expect(unlockShare(right.key, wrapped.wrappedKey)).toBe(syncKey);
      expect(() => unlockShare(wrong.key, wrapped.wrappedKey)).toThrow();
    } finally {
      wipe(right.key);
      wipe(wrong.key);
    }
  });
  it('refuses weak passwords before encrypting', async () => {
    await expect(
      protectShare('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', 'short'),
    ).rejects.toThrow('share_password');
  });
});
