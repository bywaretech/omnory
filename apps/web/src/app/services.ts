import {
  DocumentStore,
  expiredTrash,
  PersistenceCoordinator,
  RevisionRecorder,
  ReferenceIndex,
  SpatialSync,
  type VaultRepository,
  WorkspaceCommands,
} from '@omnory/application';
import {
  assetIdsOf,
  cameraSchema,
  type BlockId,
  type CameraState,
  LOCAL_LIMITS,
  vaultSettingsSchema,
  type VaultSettings,
} from '@omnory/domain';
import type { Platform } from '@omnory/platform';
import type { PersistentVaultRepository } from '@omnory/storage';
import { createContext, useContext, useSyncExternalStore } from 'react';
import type { SpaceManager } from './spaces';
import { AutoBackup } from '../features/settings/auto-backup';
import { LocalCopy } from '../features/settings/local-copy';
import { AssetService } from '../features/assets/assets';
import { SearchClient } from '../features/search/client';
import { SemanticClient, type VectorStore } from '../features/semantic/client';
import { VisualClient } from '../features/visual/client';
import { VISUAL_VECTORS_KEY } from '../features/visual/protocol';
import { purgeRevoked, readRevoked, type RevokedAccess } from './revoked-access';

export const SEMANTIC_VECTORS_KEY = 'semanticVectors.v1';
import { usePrefs } from '../state/prefs';
import { OcrService } from '../features/ocr/ocr';
import { SyncController } from '../features/sync/controller';
import { AccountManager } from '../features/account/manager';
import type { DocumentState } from '@omnory/application';
import { useUi } from '../state/ui';
import { cameraStore } from '../state/camera';

export class AppServices {
  readonly store = new DocumentStore();
  readonly spatial = new SpatialSync(this.store);
  readonly references = new ReferenceIndex(this.store);
  readonly commands = new WorkspaceCommands(this.store, this.spatial);
  readonly persistence: PersistenceCoordinator;
  readonly revisions: RevisionRecorder;
  readonly assets: AssetService;
  readonly search = new SearchClient();
  readonly semantic = new SemanticClient();
  readonly visual = new VisualClient();
  readonly visualVectors: VectorStore = {
    load: () => this.repository.getMeta(VISUAL_VECTORS_KEY),
    save: (value) =>
      this.closed ? Promise.resolve() : this.repository.setMeta(VISUAL_VECTORS_KEY, value),
  };
  readonly semanticVectors: VectorStore = {
    load: () => this.repository.getMeta(SEMANTIC_VECTORS_KEY),
    save: (value) =>
      this.closed ? Promise.resolve() : this.repository.setMeta(SEMANTIC_VECTORS_KEY, value),
  };
  accessRole: 'owner' | 'editor' | 'viewer' = 'owner';
  revoked: RevokedAccess | null = null;
  private readonly accessListeners = new Set<() => void>();
  settings: VaultSettings = vaultSettingsSchema.parse({});
  quarantined = 0;
  ocr: OcrService | null = null;
  readonly localCopy = new LocalCopy(this);
  readonly autoBackup = new AutoBackup(this);
  readonly account = new AccountManager(this);
  readonly sync = new SyncController(this);
  cloudReady: Promise<void> = Promise.resolve();
  private closed = false;
  private readonly lifecycle = new AbortController();
  private readonly settingsListeners = new Set<() => void>();
  private cameraTimer: ReturnType<typeof setTimeout> | undefined;
  private disposeView: (() => void) | null = null;
  private disposeCamera: (() => void) | null = null;

  constructor(
    readonly repository: VaultRepository,
    readonly platform: Platform,
    readonly mode: {
      workspaceId?: string;
      spaces?: SpaceManager;
      temporary: boolean;
      persistent: PersistentVaultRepository | null;
      protected: boolean;
    },
  ) {
    this.persistence = new PersistenceCoordinator(this.store, repository);
    this.revisions = new RevisionRecorder(repository, Date.now, () => LOCAL_LIMITS.revisions);
    this.assets = new AssetService(repository);
  }

  async open(): Promise<void> {
    const access = await this.repository.getMeta<{
      role?: string;
      shareId?: string;
      revokedAt?: number;
    }>('sharedAccess');
    if (access?.role === 'viewer' || access?.role === 'editor') this.accessRole = access.role;
    this.revoked = readRevoked(access);
    const loaded = await this.repository.load();
    this.quarantined = loaded.quarantined.length;
    this.store.load(loaded.snapshot);
    const stored = await this.repository.getMeta<Partial<VaultSettings>>('settings');
    const parsedSettings = vaultSettingsSchema.safeParse(stored ?? {});
    this.settings = parsedSettings.success ? parsedSettings.data : vaultSettingsSchema.parse({});
    const camera = cameraSchema.safeParse(await this.repository.getMeta<CameraState>('camera'));
    cameraStore.reset(camera.success ? camera.data : { x: -400, y: -260, zoom: 1 });
    const storedView = await this.repository.getMeta('workspaceView');
    useUi
      .getState()
      .setView(
        storedView === 'list' ||
          storedView === 'gallery' ||
          storedView === 'timeline' ||
          storedView === 'graph'
          ? storedView
          : 'canvas',
      );
    this.disposeView = useUi.subscribe((state, previous) => {
      if (state.view !== previous.view && !this.closed)
        void this.repository.setMeta('workspaceView', state.view).catch(() => undefined);
    });
    this.search.attach(this.store);
    if (usePrefs.getState().semantic) void this.semantic.start(this.store, this.semanticVectors);
    if (usePrefs.getState().visual) this.startVisual();
    this.ocr = new OcrService(this);
    if (this.sync.available && !this.revoked)
      this.cloudReady = this.account
        .restore()
        .catch(() => undefined)
        .then(() => this.sync.restore())
        .catch(() => undefined);
    await this.localCopy.start();
    await this.autoBackup.start();
    const expired = expiredTrash(
      this.store.getState(),
      Date.now(),
      this.settings.trashRetentionDays,
    );
    if (expired.length > 0) await this.purge(expired);
    this.disposeCamera = cameraStore.subscribe(() => {
      clearTimeout(this.cameraTimer);
      this.cameraTimer = setTimeout(
        () => void this.repository.setMeta('camera', cameraStore.camera).catch(() => undefined),
        600,
      );
    });
  }

  getRevoked = (): RevokedAccess | null => this.revoked;

  subscribeAccess = (listener: () => void) => {
    this.accessListeners.add(listener);
    return () => this.accessListeners.delete(listener);
  };

  async revokeSharedAccess(): Promise<void> {
    if (this.closed || this.revoked) return;
    this.sync.stop();
    this.persistence.pause();
    this.semantic.stop();
    this.visual.stop();
    await this.persistence.flush();
    await this.sync.drained();
    const revoked = await purgeRevoked(this.repository, this.settings.spaceName);
    if (!revoked) return;
    this.store.load({ blocks: [], placements: [], connectors: [] });
    useUi.getState().stopEditing();
    useUi.getState().closeDialog();
    this.revoked = revoked;
    for (const listener of this.accessListeners) listener();
  }

  getSettings = () => this.settings;

  subscribeSettings = (listener: () => void) => {
    this.settingsListeners.add(listener);
    return () => this.settingsListeners.delete(listener);
  };

  acceptSettings(settings: VaultSettings): void {
    this.settings = settings;
    for (const listener of this.settingsListeners) listener();
  }

  async updateSettings(patch: Partial<VaultSettings>): Promise<void> {
    this.acceptSettings(
      vaultSettingsSchema.parse({
        ...this.settings,
        ...patch,
        ...(patch.spaceName !== undefined &&
        patch.spaceName !== this.settings.spaceName &&
        patch.spaceNameUpdatedAt === undefined
          ? { spaceNameUpdatedAt: Date.now() }
          : {}),
      }),
    );
    this.localCopy.markDirty();
    if (patch.ocrEnabled) this.ocr?.rescan();
    await this.repository.setMeta('settings', this.settings);
    if (patch.spaceName !== undefined)
      await this.mode.spaces?.rename(this.workspaceId, this.settings.spaceName);
  }

  async purge(ids: readonly BlockId[]): Promise<number> {
    const removed = this.commands.purge(ids);
    const assetIds = removed.flatMap((b) => assetIdsOf(b.content));
    await this.persistence.flush();
    await this.repository.deleteRevisions(ids);
    if (assetIds.length > 0) {
      const stillUsed = new Set<string>();
      for (const block of this.store.getState().blocks.values()) {
        for (const id of assetIdsOf(block.content)) stillUsed.add(id);
        if (assetIds.every((id) => stillUsed.has(id))) break;
        for (const revision of await this.repository.listRevisions(block.id))
          for (const id of assetIdsOf(revision.content)) stillUsed.add(id);
      }
      await this.repository.deleteAssets(assetIds.filter((id) => !stillUsed.has(id)));
    }
    return removed.length;
  }

  startVisual(): void {
    void this.visual.start(this.store, this.assets, this.visualVectors);
  }

  get workspaceId(): string {
    return this.mode.workspaceId ?? 'default';
  }

  get signal(): AbortSignal {
    return this.lifecycle.signal;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  async dispose(): Promise<void> {
    this.closed = true;
    this.lifecycle.abort();
    clearTimeout(this.cameraTimer);
    this.disposeCamera?.();
    this.disposeView?.();
    await this.localCopy.stop();
    await this.autoBackup.stop();
    await this.ocr?.destroy();
    this.sync.stop();
    this.account.dispose();
    await this.persistence.flush().catch(() => undefined);
    this.persistence.destroy();
    this.search.destroy();
    this.semantic.stop();
    this.visual.stop();
    this.assets.clear();
    this.spatial.destroy();
    this.references.destroy();
    this.store.reset();
  }
}

export const ServicesContext = createContext<AppServices | null>(null);

export function useServices(): AppServices {
  const services = useContext(ServicesContext);
  if (!services) throw new Error('services missing');
  return services;
}

export function useDoc<T>(selector: (state: DocumentState) => T): T {
  const { store } = useServices();
  return useSyncExternalStore(store.subscribe, () => selector(store.getState()));
}

export function useVaultSettings(): VaultSettings {
  const services = useServices();
  return useSyncExternalStore(services.subscribeSettings, services.getSettings);
}
