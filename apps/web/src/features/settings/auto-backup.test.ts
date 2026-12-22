// @vitest-environment jsdom
import type { Platform } from '@omnory/platform';
import { MemoryVaultRepository } from '@omnory/storage';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppServices } from '../../app/services';
import { isAutoBackupName } from './auto-backup-schedule';

function setup() {
  const writes: { name: string; size: number; keep: number }[] = [];
  let folder: string | null = '/Users/me/Backups';
  const platform = {
    capabilities: { kind: 'desktop', os: 'mac', nativeSaveDialog: true, persistentStorage: true },
    notify: vi.fn(async () => true),
    backupFolder: {
      get: async () => folder,
      choose: async () => (folder = '/Volumes/Disk/Omnory'),
      clear: async () => void (folder = null),
      write: async (name: string, data: Uint8Array, keep: number) => {
        writes.push({ name, size: data.length, keep });
      },
    },
  } as unknown as Platform;
  const repository = new MemoryVaultRepository();
  const services = new AppServices(repository, platform, {
    temporary: false,
    persistent: repository as never,
    protected: false,
  });
  return { services, platform, writes };
}

describe('AutoBackup', () => {
  beforeEach(() => localStorage.clear());

  it('writes a timestamped backup right after being enabled', async () => {
    const { services, writes } = setup();
    await services.autoBackup.start();
    expect(services.autoBackup.getStatus().folder).toBe('/Users/me/Backups');
    services.autoBackup.setKeep(7);
    services.autoBackup.setEnabled(true);
    await services.autoBackup.runNow();
    expect(writes).toHaveLength(1);
    expect(isAutoBackupName(writes[0]!.name)).toBe(true);
    expect(writes[0]).toMatchObject({ keep: 7 });
    expect(writes[0]!.size).toBeGreaterThan(0);
    expect(services.autoBackup.getStatus()).toMatchObject({ phase: 'idle', encrypted: false });
    expect(JSON.parse(localStorage.getItem('omnory.autobackup.v1')!)).toMatchObject({
      enabled: true,
      keep: 7,
    });
    await services.autoBackup.stop();
  });

  it('backs up on startup when enabled', async () => {
    localStorage.setItem(
      'omnory.autobackup.v1',
      JSON.stringify({ enabled: true, times: [], onStart: true, keep: 5, lastRun: Date.now() }),
    );
    const second = setup();
    await second.services.autoBackup.start();
    await vi.waitFor(() => expect(second.writes).toHaveLength(1));
    await second.services.autoBackup.stop();
  });

  it('reports failure, notifies once and stays retryable', async () => {
    const { services, platform, writes } = setup();
    platform.backupFolder!.write = async () => {
      throw new Error('disk full');
    };
    await services.autoBackup.start();
    services.autoBackup.setEnabled(true);
    await services.autoBackup.runNow();
    await services.autoBackup.runNow();
    expect(services.autoBackup.getStatus().phase).toBe('error');
    expect(platform.notify).toHaveBeenCalledTimes(1);
    expect(writes).toHaveLength(0);
    await services.autoBackup.stop();
  });
});
