import { describe, expect, it } from 'vitest';
import { normalizeEmail } from '../src/core/validation.ts';

describe('email normalization', () => {
  it('accepts internationalized domains and rejects header injection or malformed input', () => {
    expect(normalizeEmail('  Ana@Exemplo.COM.br ')).toBe('ana@exemplo.com.br');
    expect(normalizeEmail('user@example.xn--p1ai')).toBe('user@example.xn--p1ai');
    for (const bad of [
      'a@b',
      'a b@example.com',
      'a@example.com\nBcc: x@y.com',
      '@example.com',
      'x'.repeat(300) + '@a.com',
      42,
    ])
      expect(() => normalizeEmail(bad)).toThrow();
  });
});
