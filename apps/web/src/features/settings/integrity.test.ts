// @vitest-environment jsdom
import type { AssetId } from '@omnory/domain';
import type { Platform } from '@omnory/platform';
import { MemoryVaultRepository } from '@omnory/storage';
import { describe, expect, it, vi } from 'vitest';
import { AppServices } from '../../app/services';
import { repairAutomatically, replaceAsset, scanIntegrity } from './integrity';

const platform = {
  capabilities: {
    kind: 'web',
    os: 'other',
    nativeSaveDialog: false,
    persistentStorage: true,
    serviceWorker: false,
    globalShortcut: false,
  },
} as unknown as Platform;

const meta = (id: string, sha: string) => ({
  id: id as AssetId,
  sha256: sha.repeat(64),
  size: 3,
  mime: 'image/png',
  name: 'x.png',
  createdAt: 1,
});

async function setup() {
  const repository = new MemoryVaultRepository();
  const services = new AppServices(repository, platform, {
    temporary: true,
    persistent: null,
    protected: false,
  });
  const used = meta('0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b', 'a');
  const orphan = meta('0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c', 'b');
  await repository.putAsset(used, new Blob([new Uint8Array([1, 2, 3])]));
  await repository.putAsset(orphan, new Blob([new Uint8Array([4, 5, 6])]));
  const id = services.commands.create(
    {
      content: {
        kind: 'image',
        assetId: used.id,
        name: 'x.png',
        mime: 'image/png',
        alt: '',
        width: 1,
        height: 1,
        ocr: null,
        crop: null,
      },
    },
    { anchor: { x: 0, y: 0 } },
  );
  await services.persistence.flush();
  return { repository, services, used, orphan, id };
}

describe('integrity check', () => {
  it('reports orphans and blocks whose files are gone, and repairs what it safely can', async () => {
    const { repository, services, used, orphan, id } = await setup();
    try {
      const healthy = await scanIntegrity(services);
      expect(healthy.assets).toBe(2);
      expect(healthy.orphans).toEqual([orphan.id]);
      expect(healthy.broken).toEqual([]);

      const original = repository.getAsset.bind(repository);
      vi.spyOn(repository, 'getAsset').mockImplementation(async (asset) =>
        asset === used.id ? null : original(asset),
      );
      const report = await scanIntegrity(services);
      expect(report.broken).toEqual([
        expect.objectContaining({ id, kind: 'image', previewOnly: false }),
      ]);
      expect(await repairAutomatically(services, report)).toBe(1);
      expect((await repository.listAssets()).map((a) => a.id)).toEqual([used.id]);
    } finally {
      await services.dispose();
    }
  });

  it('replaces a lost image and refuses a file of another kind', async () => {
    const { services, used, id } = await setup();
    try {
      vi.spyOn(services.assets, 'importFile').mockResolvedValueOnce({
        kind: 'image',
        assetId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d' as AssetId,
        name: 'novo.png',
        mime: 'image/png',
        alt: '',
        width: 40,
        height: 30,
        ocr: null,
        crop: null,
      });
      await replaceAsset(services, id, new File(['x'], 'novo.png', { type: 'image/png' }));
      const content = services.store.getState().blocks.get(id)!.content;
      expect(content).toMatchObject({ kind: 'image', width: 40, height: 30 });
      expect(content.kind === 'image' && content.assetId).not.toBe(used.id);

      vi.spyOn(services.assets, 'importFile').mockResolvedValueOnce({
        kind: 'file',
        assetId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e' as AssetId,
        name: 'a.zip',
        mime: 'application/zip',
        size: 1,
        sha256: 'c'.repeat(64),
        text: null,
        preview: null,
      });
      await expect(
        replaceAsset(services, id, new File(['x'], 'a.zip', { type: 'application/zip' })),
      ).rejects.toThrow('kind');
    } finally {
      await services.dispose();
    }
  });
});
