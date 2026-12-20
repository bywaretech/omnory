import type { WorkspaceShare } from '@omnory/api-client';
import { describe, expect, it } from 'vitest';
import { missingShares } from './shared-with-me';

const share = (
  id: string,
  vaultId: string,
  patch: Partial<WorkspaceShare> = {},
): WorkspaceShare => ({
  id,
  vaultId,
  email: null,
  role: 'editor',
  expiresAt: 100,
  createdAt: 1,
  revoked: false,
  ...patch,
});

describe('shared with me', () => {
  it('lists each workspace once, with the strongest and newest access', () => {
    const inbox = [
      share('old', 'a'),
      share('new', 'a', { createdAt: 5 }),
      share('read', 'a', { createdAt: 9, role: 'viewer' }),
      share('other', 'b', { createdAt: 7 }),
      share('gone', 'c', { revoked: true }),
    ];
    expect(missingShares(inbox, []).map((s) => s.id)).toEqual(['other', 'new']);
  });

  it('leaves out what this browser already has', () => {
    const inbox = [share('x', 'a'), share('y', 'b')];
    expect(missingShares(inbox, [{ shareId: 'x' }, { vaultId: 'b' }])).toEqual([]);
  });
});
