// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { ApiError, type EntitlementGrant, type LoginResult } from '@omnory/api-client';
import type { AppServices } from '../../app/services';
import { AccountManager } from './manager';

function setup() {
  const context = {
    isClosed: false,
    mode: { temporary: false },
    platform: { capabilities: { kind: 'web' } },
    repository: {
      getMeta: vi.fn(async () => ({
        token: 'stored-session',
        email: 'person@example.com',
        expiresAt: Date.now() + 60000,
      })),
      setMeta: vi.fn(async () => undefined),
    },
    sync: { retryIfBlocked: vi.fn() },
  };
  const manager = new AccountManager(context as unknown as AppServices);
  const result = {
    token: 'session-secret',
    expiresAt: Date.now() + 60000,
    account: { email: 'person@example.com' },
  } as LoginResult;
  return { manager, context, result };
}

describe('account login lifecycle', () => {
  it('does not store session credentials when the vault closes while the verification request is pending', async () => {
    const { manager, context, result } = setup();
    vi.spyOn(manager.api, 'verify').mockImplementation(async () => {
      context.isClosed = true;
      return result;
    });
    await expect(manager.verify('person@example.com', '123456', 'test')).rejects.toThrow();
    expect(context.repository.setMeta).not.toHaveBeenCalled();
    expect(manager.signedIn).toBe(false);
  });
  it('publishes sign-in only after session storage succeeds', async () => {
    const { manager, context, result } = setup();
    vi.spyOn(manager.api, 'verify').mockResolvedValue(result);
    context.repository.setMeta.mockRejectedValueOnce(new Error('disk full'));
    await expect(manager.verify('person@example.com', '123456', 'test')).rejects.toThrow(
      'disk full',
    );
    expect(manager.signedIn).toBe(false);
    await manager.verify('person@example.com', '123456', 'test');
    expect(manager.signedIn).toBe(true);
  });
});

it('does not change the previous workspace when a late account refresh finishes after it closes', async () => {
  const { manager, context } = setup();
  vi.spyOn(manager.api, 'me').mockImplementation(async () => {
    context.isClosed = true;
    throw new ApiError(401, 'unauthorized');
  });
  await manager.restore();
  expect(context.repository.setMeta).not.toHaveBeenCalled();
  expect(manager.signedIn).toBe(false);
});

it('ignores a successful refresh after its workspace has closed', async () => {
  const { manager, context, result } = setup();
  vi.spyOn(manager.api, 'me').mockImplementation(async () => {
    context.isClosed = true;
    return result.account;
  });
  await manager.restore();
  expect(manager.getState().phase).not.toBe('signed-in');
  expect(() => manager.sessionToken()).toThrow();
});

it.each([null, new ApiError(401, 'unauthorized'), new Error('offline')])(
  'ignores a refresh that settles after logout (%s)',
  async (error) => {
    const { manager, context, result } = setup();
    vi.spyOn(manager.api, 'me').mockRejectedValueOnce(new Error('offline'));
    await manager.restore();
    let settle!: () => void;
    const pending = new Promise<void>((resolve) => {
      settle = resolve;
    });
    vi.spyOn(manager.api, 'me').mockImplementation(async () => {
      await pending;
      if (error) throw error;
      return result.account;
    });
    vi.spyOn(manager.api, 'logout').mockResolvedValue(undefined);
    const refresh = manager.refresh();
    await manager.logout();
    const writes = context.repository.setMeta.mock.calls.length;
    settle();
    await expect(refresh).resolves.toBeNull();
    expect(manager.getState().phase).toBe('signed-out');
    expect(context.repository.setMeta).toHaveBeenCalledTimes(writes);
  },
);

it('does not restore account details from a profile response after logout', async () => {
  const { manager, result } = setup();
  vi.spyOn(manager.api, 'me').mockRejectedValueOnce(new Error('offline'));
  await manager.restore();
  let settle!: () => void;
  const pending = new Promise<void>((resolve) => {
    settle = resolve;
  });
  vi.spyOn(manager.api, 'updateProfile').mockImplementation(async () => {
    await pending;
    return result.account;
  });
  vi.spyOn(manager.api, 'logout').mockResolvedValue(undefined);
  const update = manager.updateProfile({ name: 'New name', avatar: null });
  await manager.logout();
  settle();
  await update;
  expect(manager.getState().phase).toBe('signed-out');
});

it('does not return or cache an entitlement received after logout', async () => {
  const { manager } = setup();
  vi.spyOn(manager.api, 'me').mockRejectedValueOnce(new Error('offline'));
  await manager.restore();
  let settle!: () => void;
  const pending = new Promise<void>((resolve) => {
    settle = resolve;
  });
  vi.spyOn(manager.api, 'entitlement').mockImplementation(async () => {
    await pending;
    return {
      token: 'vault-grant',
      expiresAt: Date.now() + 600000,
    } as EntitlementGrant;
  });
  vi.spyOn(manager.api, 'logout').mockResolvedValue(undefined);
  const grant = manager.entitlement('vault-id');
  await manager.logout();
  settle();
  await expect(grant).rejects.toThrow('unauthorized');
  await expect(manager.entitlement('vault-id')).rejects.toThrow('unauthorized');
});
