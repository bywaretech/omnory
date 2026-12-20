import { describe, expect, it } from 'vitest';
import {
  AVATAR_BACKGROUNDS,
  AVATAR_PATTERNS,
  defaultAvatar,
  formatAvatar,
  initials,
  isPhoto,
  parseAvatar,
  randomAvatar,
} from './avatar';

describe('generated avatars', () => {
  it('round-trips the compact format and rejects anything else', () => {
    const spec = { pattern: 'tiles', background: 11, seed: 9999 } as const;
    expect(parseAvatar(formatAvatar(spec))).toEqual(spec);
    for (const value of [
      null,
      '',
      'avatar:v1:tiles:12:1',
      'avatar:v1:nope:1:1',
      'avatar:v1:tiles:1:10000',
      'avatar:v2:tiles:1:1',
      'data:image/png;base64,AAAA',
    ])
      expect(parseAvatar(value)).toBeNull();
  });

  it('gives every account a stable default avatar', () => {
    const a = defaultAvatar('Ana@Example.com ');
    expect(defaultAvatar('ana@example.com')).toEqual(a);
    expect(AVATAR_PATTERNS).toContain(a.pattern);
    expect(a.background).toBeLessThan(AVATAR_BACKGROUNDS.length);
    const spread = new Set(
      Array.from({ length: 40 }, (_, i) => formatAvatar(defaultAvatar(`u${i}@x.io`))),
    );
    expect(spread.size).toBeGreaterThan(30);
  });

  it('shuffles to a visibly different avatar', () => {
    const current = { pattern: 'orbit', background: 3, seed: 1 } as const;
    for (let i = 0; i < 50; i++) {
      const next = randomAvatar(current);
      expect(next.pattern !== current.pattern || next.background !== current.background).toBe(true);
    }
  });

  it('derives initials and tells photos apart', () => {
    expect(initials('  ana maria silva ')).toBe('AS');
    expect(initials('Élio')).toBe('É');
    expect(initials('')).toBe('');
    expect(isPhoto('data:image/jpeg;base64,AA')).toBe(true);
    expect(isPhoto('avatar:v1:orbit:1:1')).toBe(false);
  });
});
