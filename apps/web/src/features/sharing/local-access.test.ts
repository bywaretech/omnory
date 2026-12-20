import type { ShareChallenge } from '@omnory/api-client';
import { describe, expect, it } from 'vitest';
import { localAccess } from './local-access';

const spaces = (metas: Record<string, Record<string, unknown> | 'locked'>) => ({
  getSnapshot: () => ({ spaces: Object.keys(metas).map((id) => ({ id })) }),
  repository: async (id: string) => {
    const meta = metas[id]!;
    if (meta === 'locked') throw new Error('locked');
    return { getMeta: async <T>(key: string) => meta[key] as T | undefined };
  },
});

const challenge: ShareChallenge = {
  salt: '',
  role: 'editor',
  requiresAccount: true,
  own: false,
};

const shared = (shareId: string, extra: Record<string, unknown> = {}) => ({
  sharedAccess: { shareId, role: 'editor', ...extra },
  syncIdentity: { vaultId: 'vault' },
});

describe('access already in this browser', () => {
  it('finds the same link, skipping personal and locked workspaces', async () => {
    const manager = spaces({ mine: {}, closed: 'locked', theirs: shared('link') });
    expect(await localAccess(manager, 'link', challenge)).toBe('theirs');
  });

  it('recognises another link to the same workspace only when the account is a member', async () => {
    const manager = spaces({ theirs: shared('old') });
    expect(await localAccess(manager, 'new', challenge)).toBeNull();
    expect(await localAccess(manager, 'new', { ...challenge, joinedVault: 'vault' })).toBe(
      'theirs',
    );
  });

  it('ignores revoked access and a link that grants a different permission', async () => {
    expect(
      await localAccess(spaces({ a: shared('link', { revokedAt: 1 }) }), 'link', challenge),
    ).toBeNull();
    expect(
      await localAccess(spaces({ a: shared('link') }), 'link', { ...challenge, role: 'viewer' }),
    ).toBeNull();
  });
});
