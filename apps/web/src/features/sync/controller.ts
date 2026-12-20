import type { BlockId } from '@omnory/domain';
import { DomainError } from '@omnory/domain';
import { SharingApi } from '@omnory/api-client';
import { ApiError } from '@omnory/api-client';
import {
  CollabDocs,
  withBlocks,
  type CollabRecord,
  decodePairingCode,
  decodeRecoveryCode,
  encodeRecoveryCode,
  recoverRemoteVault,
  type DeviceInfo,
  emptySyncState,
  encodePairingCode,
  type EntitlementSource,
  generateSyncKey,
  HttpSyncTransport,
  joinRemoteVault,
  LiveChannel,
  liveUrl,
  SyncEngine,
  type SyncIdentity,
  SyncKeys,
  type SyncState,
  type SyncStatus,
  type VaultUsage,
} from '@omnory/sync';
import { collabKey } from '../../app/revoked-access';
import type { AppServices } from '../../app/services';
import { LiveSession } from '../presence/session';
import { apiBaseUrl, isApiUrl } from '../account/api-base';

const IDENTITY = 'syncIdentity';
const STATE = 'syncState';
const ENABLED = 'syncEnabled';
const PAUSED_STATUS = { phase: 'paused', lastSyncAt: null } as const;
const INTERVAL = 20_000;
const LIVE_SAFETY_TICKS = 3;
const SHARE_LOST = new Set(['share_revoked']);
const LIVE_EDIT_DELAY = 400;

export function deviceLabel(): string {
  const ua = navigator.userAgent;
  const os = /Mac/.test(ua)
    ? 'macOS'
    : /Windows/.test(ua)
      ? 'Windows'
      : /Linux/.test(ua)
        ? 'Linux'
        : /iPhone|iPad|Android/.test(ua)
          ? 'Mobile'
          : 'Web';
  return `Omnory · ${os}`;
}

const keyed = (records: Record<string, CollabRecord | null>) =>
  Object.fromEntries(Object.entries(records).map(([id, record]) => [collabKey(id), record]));

export class SyncController {
  private isEnabled = true;
  private engine: SyncEngine | null = null;
  private transport: HttpSyncTransport | null = null;
  private identity: SyncIdentity | null = null;
  private interval: ReturnType<typeof setInterval> | null = null;
  private live: LiveChannel | null = null;
  private docs: CollabDocs | null = null;
  private draining: Promise<void> = Promise.resolve();
  private liveSession: LiveSession | null = null;
  private detachDocs: (() => void) | null = null;
  private verifying = false;
  private ticks = 0;
  private readonly listeners = new Set<() => void>();
  private detachEngine: (() => void) | null = null;
  private readonly onWake = () => {
    this.live?.wake();
    this.engine?.schedule(500);
  };

  constructor(private readonly services: AppServices) {}

  get session(): LiveSession | null {
    return this.liveSession;
  }

  get sharedRole(): 'viewer' | 'editor' | null {
    return this.identity?.role ?? null;
  }

  sharingKey(): string {
    if (!this.identity || this.identity.shareId) throw new Error('not_owner');
    return this.identity.syncKey;
  }

  get configured(): boolean {
    return this.identity !== null;
  }

  get available(): boolean {
    return this.services.account.available;
  }

  get enabled(): boolean {
    return this.configured && this.isEnabled;
  }

  getStatus = (): SyncStatus | null =>
    this.configured && !this.isEnabled ? PAUSED_STATUS : (this.engine?.getStatus() ?? null);

  async setEnabled(enabled: boolean): Promise<void> {
    if (this.services.isClosed) throw new DomainError('vault.locked');
    if (!this.configured) {
      if (enabled) await this.create();
      return;
    }
    if (!enabled) {
      await this.engine?.pause();
      this.live?.stop();
    }
    if (this.services.isClosed) throw new DomainError('vault.locked');
    try {
      await this.services.repository.setMeta(ENABLED, enabled);
    } catch (error) {
      if (this.isEnabled) {
        this.engine?.resume();
        this.live?.start();
      }
      throw error;
    }
    this.isEnabled = enabled;
    if (enabled) {
      this.engine?.resume();
      this.live?.start();
    }
    this.emit();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  get vaultId(): string | null {
    return this.identity?.vaultId ?? null;
  }

  async restore(): Promise<void> {
    const identity = await this.services.repository.getMeta<SyncIdentity>(IDENTITY);
    if (!identity) return;
    if (!isApiUrl(identity.serverUrl)) {
      await this.forget();
      return;
    }
    await this.start(identity);
  }

  async create(): Promise<void> {
    if (this.services.isClosed) throw new DomainError('vault.locked');
    const token = this.services.account.sessionToken();
    const remote = await this.services.account.createVault(deviceLabel());
    try {
      await this.start({ serverUrl: apiBaseUrl(), ...remote, syncKey: generateSyncKey() }, true);
    } catch (error) {
      await this.services.account.api.deleteVault(token, remote.vaultId).catch(() => undefined);
      throw error;
    }
  }

  recoveryCode(): string | null {
    return this.identity
      ? encodeRecoveryCode({ vaultId: this.identity.vaultId, syncKey: this.identity.syncKey })
      : null;
  }

  async join(code: string): Promise<void> {
    const recovery = decodeRecoveryCode(code);
    if (recovery) return this.recover(recovery.vaultId, recovery.syncKey);
    const pairing = decodePairingCode(code);
    if (!pairing) throw new Error('code');
    const entitlement = await this.ownerEntitlement(pairing.vaultId);
    const joined = await joinRemoteVault(apiBaseUrl(), {
      vaultId: pairing.vaultId,
      inviteId: pairing.inviteId,
      secret: pairing.secret,
      deviceName: deviceLabel(),
      entitlement,
    });
    await this.start(
      { serverUrl: apiBaseUrl(), vaultId: pairing.vaultId, syncKey: pairing.syncKey, ...joined },
      true,
    );
  }

  async usage(): Promise<VaultUsage | null> {
    return this.transport ? this.transport.usage() : null;
  }

  private async ownerEntitlement(vaultId: string): Promise<string> {
    try {
      return await this.services.account.entitlement(vaultId, true);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'not_owner')
        throw new Error('account', { cause: error });
      throw error;
    }
  }

  private async recover(vaultId: string, syncKey: string): Promise<void> {
    const device = await recoverRemoteVault(apiBaseUrl(), {
      vaultId,
      deviceName: deviceLabel(),
      entitlement: await this.ownerEntitlement(vaultId),
    });
    await this.start({ serverUrl: apiBaseUrl(), vaultId, syncKey, ...device }, true);
  }

  async rotate(): Promise<void> {
    const previous = this.identity;
    if (!previous) throw new Error('not configured');
    await this.engine?.pause();
    const remote = await this.services.account.createVault(deviceLabel());
    try {
      await this.start({ serverUrl: apiBaseUrl(), ...remote, syncKey: generateSyncKey() }, true);
      await this.engine!.sync();
    } catch (error) {
      await this.services.account.api
        .deleteVault(this.services.account.sessionToken(), remote.vaultId)
        .catch(() => undefined);
      await this.start(previous, true);
      throw error;
    }
    await this.services.account.api
      .deleteVault(this.services.account.sessionToken(), previous.vaultId)
      .catch(() => undefined);
  }

  async deleteRemote(): Promise<void> {
    const vaultId = this.identity?.vaultId;
    if (vaultId)
      await this.services.account.api.deleteVault(this.services.account.sessionToken(), vaultId);
    await this.forget();
  }

  async invite(): Promise<{ code: string; expiresAt: number }> {
    if (!this.transport || !this.identity) throw new Error('not configured');
    const invite = await this.transport.invite();
    return {
      code: encodePairingCode({
        vaultId: this.identity.vaultId,
        inviteId: invite.inviteId,
        secret: invite.secret,
        syncKey: this.identity.syncKey,
      }),
      expiresAt: invite.expiresAt,
    };
  }

  async devices(): Promise<{ self: string; devices: DeviceInfo[] }> {
    if (!this.transport) return { self: '', devices: [] };
    return this.transport.devices();
  }

  async revoke(deviceId: string): Promise<void> {
    await this.transport?.revoke(deviceId);
  }

  async pause(): Promise<void> {
    await this.engine?.pause();
    this.live?.stop();
    await this.docs?.flush();
  }

  drained(): Promise<void> {
    return this.draining;
  }

  resume(): void {
    if (!this.isEnabled) return;
    this.services.account.invalidateEntitlements();
    this.engine?.resume();
    this.live?.start();
  }

  retryIfBlocked(): void {
    if (!this.isEnabled || !this.engine?.isBlocked) return;
    this.services.account.invalidateEntitlements();
    this.engine.unblock();
  }

  syncNow(): Promise<unknown> {
    return this.enabled
      ? (this.engine?.sync({ force: true }) ?? Promise.resolve())
      : Promise.resolve();
  }

  async forget(): Promise<void> {
    this.stop();
    this.identity = null;
    await this.services.repository.setMeta(IDENTITY, null);
    await this.services.repository.setMeta(STATE, null);
    this.emit();
  }

  stop(): void {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
    this.live?.stop();
    this.live = null;
    this.liveSession?.destroy();
    this.liveSession = null;
    this.detachDocs?.();
    this.detachDocs = null;
    if (this.docs) this.services.persistence.companion = null;
    if (this.docs) this.draining = this.docs.destroy();
    this.docs = null;
    window.removeEventListener('online', this.onWake);
    window.removeEventListener('focus', this.onWake);
    this.detachEngine?.();
    this.engine?.destroy();
    this.engine = null;
    this.transport = null;
  }

  private watchRevocation(identity: SyncIdentity, entitlements: EntitlementSource): void {
    const status = this.engine?.getStatus();
    if (
      !identity.shareId ||
      this.verifying ||
      status?.phase !== 'blocked' ||
      status.reason !== 'auth'
    )
      return;
    this.verifying = true;
    void entitlements
      .get(true)
      .catch(async (error: unknown) => {
        if (error instanceof ApiError && SHARE_LOST.has(error.code))
          await this.services.revokeSharedAccess();
      })
      .finally(() => {
        this.verifying = false;
      });
  }

  private async openDocs(): Promise<CollabDocs> {
    const { createCollabCodec } = await import('@omnory/editors/collab');
    const { repository, store } = this.services;
    const docs = new CollabDocs(createCollabCodec(), (records) => {
      const paired = withBlocks(records, (id) => store.getState().blocks.get(id as BlockId));
      return repository.write(paired.writes, keyed(paired.records));
    });
    const shared = [...store.getState().blocks.values()].filter((block) =>
      docs.supports(block.content),
    );
    const records = await Promise.all(
      shared.map(async (block) => {
        const record = await repository.getMeta<CollabRecord | null>(collabKey(block.id));
        return record ? ([block.id, record] as [string, CollabRecord]) : null;
      }),
    );
    docs.load(records.filter((entry) => entry !== null));
    return docs;
  }

  private async start(identity: SyncIdentity, fresh = false): Promise<void> {
    if (this.services.isClosed) throw new DomainError('vault.locked');
    this.stop();
    if (fresh)
      await this.services.repository.write([], {
        [IDENTITY]: identity,
        [STATE]: emptySyncState(),
        [ENABLED]: true,
      });
    this.isEnabled = fresh || (await this.services.repository.getMeta<boolean>(ENABLED)) !== false;
    const stored = fresh ? null : await this.services.repository.getMeta<SyncState>(STATE);
    const state = stored && typeof stored.cursor === 'number' ? stored : emptySyncState();
    const docs = await this.openDocs();
    if (this.services.isClosed) return;
    this.identity = identity;
    this.docs = docs;
    this.services.persistence.companion = (ids) => keyed(docs.snapshot(ids));
    this.detachDocs = this.services.store.onCommit((changes, source) => {
      if (source === 'load') return;
      for (const change of changes)
        if (change.kind === 'block') docs.follow(change.before, change.after, source === 'remote');
    });
    const keys = new SyncKeys(identity.syncKey);
    this.liveSession = new LiveSession({
      docs,
      keys,
      store: this.services.store,
      send: (message) => this.live?.send(message) ?? false,
      writable: identity.role !== 'viewer',
    });
    let sharedGrant: { token: string; expiresAt: number; session: string } | null = null;
    const entitlements: EntitlementSource = {
      get: async (force) => {
        if (identity.shareId) {
          const session = identity.guest ? 'guest' : this.services.account.sessionToken();
          if (
            !force &&
            sharedGrant &&
            sharedGrant.session === session &&
            sharedGrant.expiresAt > Date.now() + 60_000
          )
            return sharedGrant.token;
          const grant = identity.guest
            ? await new SharingApi(apiBaseUrl()).guest(
                identity.shareId,
                `${identity.deviceId}.${identity.token}`,
              )
            : await this.services.account.api.entitlement(
                session,
                identity.vaultId,
                identity.shareId,
              );
          sharedGrant = { ...grant, session };
          return grant.token;
        }
        return this.services.account.entitlement(identity.vaultId, force);
      },
    };
    this.transport = new HttpSyncTransport(
      identity.serverUrl,
      identity.vaultId,
      identity.deviceId,
      identity.token,
      entitlements,
    );
    this.engine = new SyncEngine({
      readOnly: identity.role === 'viewer',
      editDelayMs: () => (this.live?.connected ? LIVE_EDIT_DELAY : 1500),
      store: this.services.store,
      repository: this.services.repository,
      transport: this.transport,
      keys,
      collab: docs,
      deviceId: identity.deviceId,
      state,
      workspace: {
        getName: () => this.services.settings.spaceName,
        updatedAt: () =>
          Math.max(
            this.services.settings.spaceNameUpdatedAt,
            this.services.settings.prefsUpdatedAt,
          ),
        getPrefs: () =>
          this.services.settings.syncPrefs
            ? { organizerPlans: this.services.settings.organizerPlans }
            : null,
        setPrefs: async (prefs, prefsUpdatedAt) => {
          if (this.services.isClosed) throw new DomainError('vault.locked');
          if (!this.services.settings.syncPrefs) return;
          const plans = (prefs as { organizerPlans?: unknown } | null)?.organizerPlans;
          if (!Array.isArray(plans)) return;
          await this.services.updateSettings({
            organizerPlans: plans
              .filter((p): p is Record<string, unknown> => typeof p === 'object' && p !== null)
              .slice(0, 50),
            prefsUpdatedAt,
          });
        },
        setName: async (spaceName, spaceNameUpdatedAt) => {
          if (this.services.isClosed) throw new DomainError('vault.locked');
          await this.services.updateSettings({ spaceName, spaceNameUpdatedAt });
        },
      },
      beforeSync: () => this.services.persistence.requireSaved(),
      commitRemote: (batch, next, records) => {
        const paired = withBlocks(
          records,
          (id) => this.services.store.getState().blocks.get(id as BlockId),
          batch,
        );
        return this.services.repository.write(paired.writes, {
          ...keyed(paired.records),
          [STATE]: next,
        });
      },
      saveState: (next) => this.services.repository.setMeta(STATE, next),
    });
    this.detachEngine = this.engine.subscribe(() => {
      this.emit();
      this.watchRevocation(identity, entitlements);
    });
    this.live = new LiveChannel({
      url: liveUrl(identity.serverUrl, identity.vaultId),
      credentials: async (force) => ({
        token: `${identity.deviceId}.${identity.token}`,
        entitlement: await entitlements.get(force),
      }),
      onChange: () => this.engine?.schedule(0),
      onMessage: (message) => this.liveSession?.handle(message),
      onStatus: (connected) => this.liveSession?.connected(connected),
    });
    this.interval = setInterval(() => {
      this.ticks += 1;
      if (this.live?.connected && this.ticks % LIVE_SAFETY_TICKS !== 0) return;
      this.engine?.schedule(0);
    }, INTERVAL);
    window.addEventListener('online', this.onWake);
    window.addEventListener('focus', this.onWake);
    this.emit();
    if (!this.isEnabled) await this.engine.pause();
    else {
      this.engine.schedule(fresh ? 0 : 800);
      this.live.start();
    }
  }
}
