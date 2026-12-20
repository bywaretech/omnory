// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { AppServices } from '../../app/services';
import { SyncController } from './controller';

function setup() {
  const remote = { vaultId: 'new-empty-vault', deviceId: 'device', token: 'device-token' };
  const services = {
    isClosed: false,
    repository: { write: vi.fn(async () => undefined) },
    account: {
      available: true,
      sessionToken: () => 'account-token',
      createVault: vi.fn(async () => remote),
      api: { deleteVault: vi.fn(async () => undefined) },
    },
  };
  return { remote, services, sync: new SyncController(services as unknown as AppServices) };
}

describe('cloud setup failures', () => {
  it('cleans up the newly created empty remote when local identity storage fails', async () => {
    const { sync, services, remote } = setup();
    services.repository.write.mockRejectedValueOnce(new Error('disk full'));
    await expect(sync.create()).rejects.toThrow('disk full');
    expect(sync.configured).toBe(false);
    expect(services.account.api.deleteVault).toHaveBeenCalledWith('account-token', remote.vaultId);
  });
  it('does not save sync credentials after the vault closes while setup is pending', async () => {
    const { sync, services, remote } = setup();
    services.account.createVault.mockImplementationOnce(async () => {
      services.isClosed = true;
      return remote;
    });
    await expect(sync.create()).rejects.toThrow();
    expect(services.repository.write).not.toHaveBeenCalled();
    expect(services.account.api.deleteVault).toHaveBeenCalledWith('account-token', remote.vaultId);
  });
});
