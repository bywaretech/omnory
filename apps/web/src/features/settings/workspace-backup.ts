import { DomainError, vaultSettingsSchema } from '@omnory/domain';
import type { BackupData } from '@omnory/transform';
import type { AppServices } from '../../app/services';
import { unlockVault } from '../../app/vault';
import { type BackupGaps, collectBackup, readAssets, settleGaps } from './restore';

export async function lockedBackupSpaces(services: AppServices) {
  const manager = services.mode.spaces;
  if (!manager) return [];
  const out = [];
  for (const entry of manager.getSnapshot().spaces) {
    if (entry.id === services.workspaceId) continue;
    const repo = await manager.repository(entry.id);
    if ((await repo.system()).keyring && !repo.isSealed) out.push(entry);
  }
  return out;
}

export async function collectWorkspaceBackup(
  services: AppServices,
  secrets: Record<string, string>,
  signal?: AbortSignal,
): Promise<{ data: BackupData; gaps: BackupGaps }> {
  const manager = services.mode.spaces;
  if (!manager) return collectBackup(services, signal);
  const check = () => {
    if (services.isClosed) throw new DomainError('vault.locked');
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
  };
  const relock = [];
  await services.sync.pause();
  try {
    check();
    const { data: root, gaps } = await collectBackup(services, signal);
    root.workspaces = [];
    for (const entry of manager.getSnapshot().spaces) {
      if (entry.id === services.workspaceId) continue;
      check();
      const repo = await manager.repository(entry.id);
      const info = await repo.system();
      if (info.keyring && !repo.isSealed) {
        relock.push(repo);
        if (!(await unlockVault(repo, info.keyring, secrets[entry.id] ?? '', 'password')))
          throw new DomainError('vault.wrongPassword');
      }
      check();
      const loaded = await repo.load();
      gaps.records += loaded.quarantined.length;
      const { assets, missing } = await readAssets(repo, check);
      const revisions = [];
      for (const block of loaded.snapshot.blocks)
        revisions.push(...(await repo.listRevisions(block.id)));
      const stored = vaultSettingsSchema.safeParse((await repo.getMeta('settings')) ?? {});
      if (!stored.success) gaps.records++;
      const settings = stored.success ? stored.data : vaultSettingsSchema.parse({});
      settings.recentSearches = [];
      const camera = await repo.getMeta('camera');
      const workspaceView = await repo.getMeta('workspaceView');
      const settled = settleGaps(
        {
          ...loaded.snapshot,
          revisions,
          assets,
          meta: {
            ...(settings ? { settings } : {}),
            ...(camera ? { camera } : {}),
            ...(workspaceView ? { workspaceView } : {}),
          },
        },
        missing,
      );
      gaps.assets += settled.gaps.assets;
      gaps.records += settled.gaps.records;
      root.workspaces.push({ id: entry.id, name: entry.name, data: settled.data });
    }
    check();
    return { data: root, gaps };
  } finally {
    for (const repo of relock) repo.lock();
    if (!services.isClosed) services.sync.resume();
  }
}
