// @vitest-environment jsdom
import { DomainError, vaultSettingsSchema } from '@omnory/domain';
import type { Platform } from '@omnory/platform';
import { MemoryVaultRepository } from '@omnory/storage';
import { makeBlock, makePlacement, textContent } from '@omnory/test-fixtures';
import { createBackup, readBackup, type BackupData } from '@omnory/transform';
import { describe, expect, it, vi } from 'vitest';
import { AppServices } from '../../app/services';
import { applyRestore, collectBackup } from './restore';

const platform: Platform = {
  capabilities: {
    kind: 'web',
    os: 'other',
    nativeSaveDialog: false,
    persistentStorage: true,
    serviceWorker: false,
    globalShortcut: false,
  },
  saveFile: async () => 'cancelled',
  openExternal: async () => false,
  storageInfo: async () => ({ usage: null, quota: null, persisted: true }),
  requestPersistence: async () => true,
  setCaptureShortcut: async () => ({ ok: false, reason: 'unavailable' }),
  notify: async () => false,
  notificationsAllowed: async () => false,
};

function incoming(): BackupData {
  const block = makeBlock(textContent('Conteúdo restaurado'));
  return {
    blocks: [block],
    placements: [makePlacement(block, 50, 80)],
    connectors: [],
    revisions: [],
    assets: [],
    meta: {
      settings: {
        spaceName: 'Backup',
        collections: [{ id: 'restored', name: 'Restaurada', query: 'restaurado' }],
      },
    },
  };
}

async function setup() {
  const repository = new MemoryVaultRepository();
  const services = new AppServices(repository, platform, {
    temporary: true,
    persistent: null,
    protected: false,
  });
  const old = services.commands.create(
    { content: textContent('Conteúdo local') },
    { anchor: { x: 0, y: 0 } },
  );
  await services.persistence.flush();
  services.search.attach(services.store);
  await services.updateSettings({
    spaceName: 'Local',
    collections: [{ id: 'local', name: 'Local', query: 'local' }],
  });
  return { services, repository, old };
}

describe('restoration coordination', () => {
  it('keeps the current workspace and history on quota failure, then allows retry', async () => {
    const { services, repository, old } = await setup();
    try {
      const data = incoming();
      repository.failNextWrite = new DomainError('storage.quota');
      await expect(applyRestore(services, data, 'replace')).rejects.toMatchObject({
        code: 'storage.quota',
      });
      expect(services.store.getState().blocks.has(old)).toBe(true);
      expect(services.store.canUndo).toBe(true);
      expect(services.settings.spaceName).toBe('Local');
      expect((await repository.load()).snapshot.blocks[0]?.id).toBe(old);
      expect(await applyRestore(services, data, 'replace')).toBe(1);
      expect(services.store.getState().blocks.has(old)).toBe(false);
      expect(services.store.canUndo).toBe(false);
      expect(services.settings.collections[0]?.id).toBe('restored');
      expect(await repository.getMeta('settings')).toEqual(services.settings);
      expect(services.persistence.hasUnsaved).toBe(false);
      expect((await services.search.query('local'))?.hits).toEqual([]);
      expect((await services.search.query('restaurado'))?.hits[0]?.id).toBe(data.blocks[0]?.id);
    } finally {
      await services.dispose();
    }
  });

  it('starts revision history from restored content when an imported block reuses an existing ID', async () => {
    const { services, repository, old } = await setup();
    try {
      services.revisions.begin(services.store.getState().blocks.get(old)!);
      const data = incoming();
      data.blocks[0]!.id = old;
      data.placements[0]!.id = old;
      await applyRestore(services, data, 'replace');
      services.revisions.begin(services.store.getState().blocks.get(old)!);
      services.commands.updateContent(old, textContent('Editado depois de restaurar'));
      await services.revisions.end(services.store.getState().blocks.get(old));
      expect((await repository.listRevisions(old))[0]?.content).toEqual(
        textContent('Conteúdo restaurado'),
      );
    } finally {
      await services.dispose();
    }
  });

  it('does not publish imported content or settings before the transaction commits', async () => {
    const { services, repository, old } = await setup();
    try {
      const restore = repository.restore.bind(repository);
      let release!: () => void;
      let entered!: () => void;
      const waiting = new Promise<void>((resolve) => {
        release = resolve;
      });
      const started = new Promise<void>((resolve) => {
        entered = resolve;
      });
      vi.spyOn(repository, 'restore').mockImplementation(async (batch) => {
        entered();
        await waiting;
        await restore(batch);
      });
      const result = applyRestore(services, incoming(), 'replace');
      await started;
      expect(services.store.getState().blocks.has(old)).toBe(true);
      expect(services.settings.spaceName).toBe('Local');
      release();
      expect(await result).toBe(1);
      expect(services.settings.spaceName).toBe('Backup');
    } finally {
      await services.dispose();
    }
  });

  it('does not republish restored content if the vault closes while storage is committing', async () => {
    const { services, repository } = await setup();
    const restore = repository.restore.bind(repository);
    let release!: () => void;
    let entered!: () => void;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    vi.spyOn(repository, 'restore').mockImplementation(async (batch) => {
      entered();
      await waiting;
      await restore(batch);
    });
    const result = applyRestore(services, incoming(), 'replace');
    await started;
    await services.dispose();
    release();
    await expect(result).rejects.toMatchObject({ code: 'vault.locked' });
    expect(services.store.getState().blocks.size).toBe(0);
    expect(services.ocr).toBeNull();
    expect(services.settings.spaceName).toBe('Local');
  });

  it('merges collections and new blocks, keeps conflicts, and can undo imported blocks', async () => {
    const { services, repository, old } = await setup();
    try {
      const data = incoming();
      data.blocks.push({
        ...services.store.getState().blocks.get(old)!,
        content: textContent('Não sobrescrever'),
      });
      expect(await applyRestore(services, data, 'merge')).toBe(1);
      expect(services.store.getState().blocks.get(old)?.content).toEqual(
        textContent('Conteúdo local'),
      );
      expect(services.settings.spaceName).toBe('Local');
      expect(services.settings.collections.map((c) => c.id)).toEqual(['local', 'restored']);
      services.store.undo();
      await services.persistence.flush();
      expect((await repository.load()).snapshot.blocks.map((b) => b.id)).toEqual([old]);
    } finally {
      await services.dispose();
    }
  });

  it('refuses invalid settings and cannot produce a backup after an unsuccessful save', async () => {
    const { services, repository, old } = await setup();
    try {
      const data = incoming();
      data.meta['settings'] = { collections: 'invalid' };
      await expect(applyRestore(services, data, 'replace')).rejects.toMatchObject({
        code: 'backup.invalid',
      });
      services.commands.updateContent(old, textContent('Ainda não salvo'));
      repository.failNextWrite = new DomainError('storage.quota');
      await expect(collectBackup(services)).rejects.toMatchObject({ code: 'storage.quota' });
      expect(services.persistence.hasUnsaved).toBe(true);
      expect(vaultSettingsSchema.safeParse(services.settings).success).toBe(true);
    } finally {
      await services.dispose();
    }
  });

  it('still produces a restorable backup when an attachment payload is unreadable', async () => {
    const { services, repository } = await setup();
    try {
      const meta = {
        id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
        sha256: '039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81',
        size: 3,
        mime: 'image/png',
        name: 'x.png',
        createdAt: 1,
      } as const;
      await repository.putAsset(meta as never, new Blob([new Uint8Array([1, 2, 3])]));
      services.commands.create(
        {
          content: {
            kind: 'image',
            assetId: meta.id as never,
            name: 'x.png',
            mime: 'image/png',
            alt: '',
            width: 1,
            height: 1,
            ocr: null,
            crop: null,
          },
        },
        { anchor: { x: 400, y: 0 } },
      );
      await services.persistence.flush();
      vi.spyOn(repository, 'getAsset').mockResolvedValue(null);
      const { data, gaps } = await collectBackup(services);
      expect(gaps).toEqual({ assets: 1, records: 0 });
      const restored = await readBackup(await createBackup(data));
      expect(restored.data.missingAssets).toEqual([meta.id]);
      expect(restored.data.blocks).toHaveLength(data.blocks.length);
    } finally {
      await services.dispose();
    }
  });
});
