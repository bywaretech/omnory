import { createKeyring, wipe } from '@omnory/crypto';
import type { BackupData } from '@omnory/transform';
import { sealedCodec } from '@omnory/storage';
import {
  DEFAULT_SPACE_ID,
  DomainError,
  SCHEMA_VERSION,
  spaceCatalogSchema,
  vaultSettingsSchema,
  cameraSchema,
  type SpaceCatalogData,
  type SpaceEntry,
} from '@omnory/domain';
import { nativeRecordDriver, type Platform } from '@omnory/platform';
import { purgeRevoked } from './revoked-access';
import {
  IdbVaultRepository,
  SqliteVaultRepository,
  type PersistentVaultRepository,
} from '@omnory/storage';

async function openSpaceRepository(
  platform: Platform,
  id: string,
): Promise<PersistentVaultRepository> {
  if (platform.capabilities.kind === 'web')
    return IdbVaultRepository.open(id === DEFAULT_SPACE_ID ? 'omnory' : `omnory-space-${id}`);
  return SqliteVaultRepository.open(await nativeRecordDriver(id), async () => {
    if (id === DEFAULT_SPACE_ID) {
      const previous = await IdbVaultRepository.open();
      try {
        return await previous.exportRaw();
      } finally {
        previous.close();
      }
    }
    return [
      { store: 'system', key: 'schemaVersion', value: SCHEMA_VERSION },
      { store: 'system', key: 'createdAt', value: Date.now() },
    ];
  });
}

export class SpaceManager {
  private readonly repositories = new Map<string, PersistentVaultRepository>();
  private readonly listeners = new Set<() => void>();
  private tail: Promise<unknown> = Promise.resolve();
  private constructor(
    private readonly catalog: PersistentVaultRepository,
    readonly platform: Platform,
    private data: SpaceCatalogData,
  ) {}
  static async open(platform: Platform, catalogId = 'catalog'): Promise<SpaceManager> {
    const catalog = await openSpaceRepository(platform, catalogId);
    const stored = await catalog.getMeta<unknown>('spaceCatalog');
    const data =
      stored === undefined
        ? {
            version: 1 as const,
            activeId: DEFAULT_SPACE_ID,
            spaces: [{ id: DEFAULT_SPACE_ID, name: '', createdAt: Date.now() }],
          }
        : spaceCatalogSchema.parse(stored);
    if (stored === undefined) await catalog.setMeta('spaceCatalog', data);
    return new SpaceManager(catalog, platform, data);
  }
  getSnapshot = (): SpaceCatalogData => this.data;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  async repository(id: string): Promise<PersistentVaultRepository> {
    if (!this.data.spaces.some((s) => s.id === id)) throw new DomainError('storage.unavailable');
    let repo = this.repositories.get(id);
    if (!repo) {
      repo = await openSpaceRepository(this.platform, id);
      this.repositories.set(id, repo);
    }
    return repo;
  }
  async peekMeta(id: string, keys: readonly string[]): Promise<Record<string, unknown> | null> {
    if (!this.data.spaces.some((s) => s.id === id)) return null;
    const cached = this.repositories.get(id);
    if (!cached && this.platform.capabilities.kind !== 'web') return null;
    let repo = cached;
    try {
      repo ??= await openSpaceRepository(this.platform, id);
      if (repo.isSealed) return null;
      const values: Record<string, unknown> = {};
      for (const key of keys) values[key] = await repo.getMeta(key).catch(() => null);
      return values;
    } catch {
      return null;
    } finally {
      if (!cached) repo?.close();
    }
  }
  async purgeRevoked(id: string): Promise<boolean> {
    const entry = this.data.spaces.find((s) => s.id === id);
    const cached = this.repositories.get(id);
    if (!entry || (!cached && this.platform.capabilities.kind !== 'web')) return false;
    let repo = cached;
    try {
      repo ??= await openSpaceRepository(this.platform, id);
      if (repo.isSealed) return false;
      return (await purgeRevoked(repo, entry.name)) !== null;
    } catch {
      return false;
    } finally {
      if (!cached) repo?.close();
    }
  }

  async remove(id: string): Promise<void> {
    if (id === DEFAULT_SPACE_ID || this.platform.capabilities.kind !== 'web')
      throw new DomainError('storage.unavailable');
    if (!this.data.spaces.some((s) => s.id === id)) return;
    this.repositories.get(id)?.close();
    this.repositories.delete(id);
    await new Promise<void>((resolve) => {
      const request = indexedDB.deleteDatabase(`omnory-space-${id}`);
      request.onsuccess = request.onerror = request.onblocked = () => resolve();
    });
    await this.update((data) => ({ ...data, spaces: data.spaces.filter((s) => s.id !== id) }));
  }

  private update(change: (data: SpaceCatalogData) => SpaceCatalogData): Promise<void> {
    const task = this.tail.then(async () => {
      const next = spaceCatalogSchema.parse(change(this.data));
      await this.catalog.setMeta('spaceCatalog', next);
      this.data = next;
      for (const listener of this.listeners) listener();
    });
    this.tail = task.catch(() => undefined);
    return task;
  }
  async create(name: string, initialMeta: Record<string, unknown> = {}): Promise<SpaceEntry> {
    const entry = {
      id: crypto.randomUUID(),
      createdLocally: true,
      name: name.trim().slice(0, 240),
      createdAt: Date.now(),
    };
    const repo = await openSpaceRepository(this.platform, entry.id);
    try {
      await repo.write([], { ...initialMeta, settings: { spaceName: entry.name } });
      await this.update((data) => ({ ...data, spaces: [...data.spaces, entry] }));
      this.repositories.set(entry.id, repo);
      return entry;
    } catch (error) {
      repo.close();
      throw error;
    }
  }
  setActive(id: string): Promise<void> {
    return this.update((data) => ({ ...data, activeId: id }));
  }
  rename(id: string, name: string): Promise<void> {
    if (this.data.spaces.find((s) => s.id === id)?.name === name) return Promise.resolve();
    return this.update((data) => ({
      ...data,
      spaces: data.spaces.map((s) => (s.id === id ? { ...s, name: name.slice(0, 240) } : s)),
    }));
  }
  async importBackups(
    data: BackupData,
    password: string | undefined,
    check: () => void,
  ): Promise<SpaceEntry[]> {
    const parts = [
      { id: 'source', name: '', data: { ...data, workspaces: undefined } },
      ...(data.workspaces ?? []),
    ];
    if (parts.length + this.data.spaces.length > 1000) throw new DomainError('storage.quota');
    const names = new Set(this.data.spaces.map((s) => s.name));
    const staged: { entry: SpaceEntry; repo: PersistentVaultRepository }[] = [];
    let published = false;
    let key: Awaited<ReturnType<typeof createKeyring>> | undefined;
    try {
      if (password) key = await createKeyring(password, { withRecovery: false });
      for (const part of parts) {
        check();
        const settings = vaultSettingsSchema.parse(part.data.meta['settings'] ?? {});
        const base = settings.spaceName || part.name || 'Workspace';
        let name = base;
        for (let suffix = 2; names.has(name); suffix++) name = `${base.slice(0, 225)} (${suffix})`;
        names.add(name);
        const entry = {
          id: crypto.randomUUID(),
          createdLocally: true,
          name,
          createdAt: Date.now(),
        };
        const repo = await openSpaceRepository(this.platform, entry.id);
        staged.push({ entry, repo });
        if (key) await repo.reencode(sealedCodec(key.dek), key.keyring);
        check();
        await repo.restore({
          replace: true,
          snapshot: {
            blocks: part.data.blocks,
            placements: part.data.placements,
            connectors: part.data.connectors,
          },
          revisions: part.data.revisions,
          assets: part.data.assets.map((a) => ({
            meta: a.meta,
            data: new Blob([a.data as BlobPart], { type: a.meta.mime }),
          })),
          meta: {
            settings: { ...settings, spaceName: entry.name },
            ...(part.data.meta['workspaceView'] === 'list' ||
            part.data.meta['workspaceView'] === 'gallery'
              ? { workspaceView: part.data.meta['workspaceView'] }
              : {}),
            ...(part.data.meta['camera']
              ? { camera: cameraSchema.parse(part.data.meta['camera']) }
              : {}),
          },
        });
      }
      check();
      await this.update((data) => {
        check();
        return { ...data, spaces: [...data.spaces, ...staged.map((s) => s.entry)] };
      });
      published = true;
      for (const { entry, repo } of staged) {
        repo.lock();
        this.repositories.set(entry.id, repo);
      }
      return staged.map((s) => s.entry);
    } finally {
      for (const { repo } of staged) {
        repo.lock();
        if (!published) repo.close();
      }
      wipe(key?.dek);
    }
  }

  close(): void {
    for (const repo of this.repositories.values()) repo.close();
    this.catalog.close();
    this.listeners.clear();
  }
  lockAll(): void {
    for (const repo of this.repositories.values()) repo.lock();
  }
}
