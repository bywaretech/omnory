import {
  blockChange,
  type Change,
  connectorChange,
  placementChange,
  type VaultRepository,
} from '@omnory/application';
import { assetIdsOf, DomainError, vaultSettingsSchema, cameraSchema } from '@omnory/domain';
import { useUi } from '../../state/ui';
import { cameraStore } from '../../state/camera';
import { OcrService } from '../ocr/ocr';
import type { BackupData } from '@omnory/transform';
import type { AppServices } from '../../app/services';

export interface BackupGaps {
  assets: number;
  records: number;
}

export async function readAssets(
  repository: Pick<VaultRepository, 'listAssets' | 'getAsset'>,
  check: () => void,
): Promise<{ assets: BackupData['assets']; missing: string[] }> {
  const assets: BackupData['assets'] = [];
  const missing: string[] = [];
  for (const meta of await repository.listAssets()) {
    check();
    const blob = await repository.getAsset(meta.id).catch(() => null);
    if (blob) assets.push({ meta, data: new Uint8Array(await blob.arrayBuffer()) });
    else missing.push(meta.id);
  }
  return { assets, missing };
}

export function settleGaps(
  data: Omit<BackupData, 'missingAssets' | 'workspaces'>,
  missing: readonly string[],
): { data: BackupData; gaps: BackupGaps } {
  const present = new Set(data.assets.map((a) => a.meta.id));
  const blockIds = new Set(data.blocks.map((b) => b.id));
  const placements = data.placements.filter((p) => blockIds.has(p.id));
  const connectors = data.connectors.filter((c) => blockIds.has(c.from) && blockIds.has(c.to));
  const revisions = data.revisions.filter(
    (r) => blockIds.has(r.blockId) && assetIdsOf(r.content).every((id) => present.has(id)),
  );
  const absent = new Set(missing);
  for (const block of data.blocks)
    for (const id of assetIdsOf(block.content)) if (!present.has(id)) absent.add(id);
  const records =
    data.placements.length -
    placements.length +
    data.connectors.length -
    connectors.length +
    data.revisions.length -
    revisions.length;
  return {
    data: {
      ...data,
      placements,
      connectors,
      revisions,
      ...(absent.size ? { missingAssets: [...absent] } : {}),
    },
    gaps: { assets: absent.size, records },
  };
}

export async function collectBackup(
  services: AppServices,
  signal?: AbortSignal,
): Promise<{ data: BackupData; gaps: BackupGaps }> {
  await services.persistence.flush();
  if (services.persistence.hasUnsaved) {
    const status = services.persistence.getStatus();
    throw status.phase === 'error' ? status.error : new DomainError('storage.unavailable');
  }
  const state = services.store.getState();
  const { assets, missing } = await readAssets(services.repository, () => {
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
  });
  const revisions = [];
  for (const block of state.blocks.values())
    revisions.push(...(await services.repository.listRevisions(block.id)));
  return settleGaps(
    {
      blocks: [...state.blocks.values()],
      placements: [...state.placements.values()],
      connectors: [...state.connectors.values()],
      revisions,
      assets,
      meta: {
        settings: { ...services.settings, recentSearches: [] },
        camera: { ...cameraStore.camera },
        workspaceView: useUi.getState().view,
      },
    },
    missing,
  );
}

export function countConflicts(services: AppServices, data: BackupData): number {
  const blocks = services.store.getState().blocks;
  return data.blocks.filter((b) => blocks.has(b.id)).length;
}

export async function applyRestore(
  services: AppServices,
  data: BackupData,
  mode: 'merge' | 'replace',
): Promise<number> {
  if (services.isClosed) throw new DomainError('vault.locked');
  const { store, repository } = services;
  const parsed =
    data.meta['settings'] === undefined
      ? null
      : vaultSettingsSchema.safeParse(data.meta['settings']);
  if (parsed && !parsed.success) throw new DomainError('backup.invalid', { reason: 'settings' });
  const importedSettings = parsed?.success ? parsed.data : null;
  const camera =
    data.meta['camera'] === undefined ? null : cameraSchema.safeParse(data.meta['camera']);
  if (camera && !camera.success) throw new DomainError('backup.invalid', { reason: 'camera' });
  const hadOcr = services.ocr !== null;
  await services.sync.pause();
  try {
    if (services.isClosed) throw new DomainError('vault.locked');
    await services.ocr?.destroy();
    services.ocr = null;
    await services.persistence.flush();
    if (services.persistence.hasUnsaved) {
      const status = services.persistence.getStatus();
      throw status.phase === 'error' ? status.error : new DomainError('storage.unavailable');
    }
    services.persistence.pause();
    const state = store.getState();
    const blocks = data.blocks.filter((b) => mode === 'replace' || !state.blocks.has(b.id));
    const restoredIds = new Set(blocks.map((b) => b.id));
    const placements = data.placements.filter((p) => restoredIds.has(p.id));
    const known = new Set([...(mode === 'merge' ? state.blocks.keys() : []), ...restoredIds]);
    const connectors = data.connectors.filter(
      (c) =>
        (mode === 'replace' || !state.connectors.has(c.id)) && known.has(c.from) && known.has(c.to),
    );
    const mergeById = <T extends { id: string }>(local: T[], incoming: T[]): T[] => {
      const ids = new Set(local.map((item) => item.id));
      return [...local, ...incoming.filter((item) => !ids.has(item.id))];
    };
    const settings = !importedSettings
      ? services.settings
      : mode === 'replace'
        ? importedSettings
        : {
            ...services.settings,
            bookmarks: mergeById(services.settings.bookmarks, importedSettings.bookmarks),
            collections: mergeById(services.settings.collections, importedSettings.collections),
          };
    const validatedSettings = vaultSettingsSchema.safeParse(settings);
    if (!validatedSettings.success)
      throw new DomainError('backup.invalid', { reason: 'settings limits' });
    const changes: Change[] =
      mode === 'replace'
        ? [
            ...[...state.blocks.values()].map((b) => blockChange(b, null)),
            ...[...state.placements.values()].map((p) => placementChange(p, null)),
            ...[...state.connectors.values()].map((c) => connectorChange(c, null)),
          ]
        : [];
    changes.push(...blocks.map((b) => blockChange(null, b)));
    changes.push(...placements.map((p) => placementChange(null, p)));
    changes.push(...connectors.map((c) => connectorChange(null, c)));
    if (services.isClosed) throw new DomainError('vault.locked');
    await repository.restore({
      replace: mode === 'replace',
      snapshot: { blocks, placements, connectors },
      revisions: data.revisions.filter((r) => restoredIds.has(r.blockId)),
      assets: data.assets.map((a) => ({
        meta: a.meta,
        data: new Blob([a.data as BlobPart], { type: a.meta.mime }),
      })),
      meta: {
        settings: validatedSettings.data,
        ...(mode === 'replace' && camera?.success ? { camera: camera.data } : {}),
      },
    });
    if (services.isClosed) throw new DomainError('vault.locked');
    if (mode === 'replace') {
      services.assets.clear();
      services.revisions.reset();
      store.clearHistory();
    }
    store.commit('restore', changes, { record: mode === 'merge', restored: true });
    services.acceptSettings(validatedSettings.data);
    await services.mode.spaces?.rename(services.workspaceId, validatedSettings.data.spaceName);
    if (mode === 'replace' && camera?.success) cameraStore.reset(camera.data);
    return blocks.length;
  } finally {
    if (!services.isClosed) {
      services.persistence.resume();
      if (hadOcr) services.ocr = new OcrService(services);
      services.sync.resume();
    }
  }
}
