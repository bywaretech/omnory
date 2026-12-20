import { ApiError } from '@omnory/api-client';
import {
  type Change,
  type DocumentStore,
  type EntityWrite,
  type VaultRepository,
} from '@omnory/application';
import { sha256Hex, utf8 } from '@omnory/crypto';
import {
  type AssetId,
  type AssetMeta,
  assetIdsOf,
  assetMetaSchema,
  type Block,
  blockSchema,
  connectorSchema,
  type EntityKind,
  newRevisionId,
  placementSchema,
} from '@omnory/domain';
import { z } from 'zod/mini';
import type { CollabDocs, CollabRecord } from './collab';
import { mergeBlocks, mergeFields } from './merge';
import type { SyncKeys } from './keys';
import type { SyncTransport } from './transport';

export type Clock = [wall: number, counter: number, device: string];

export interface SyncState {
  cursor: number;
  counter: number;
  clocks: Record<string, Clock>;
  uploaded: string[];
  retainedAt?: number;
  verifiedAt?: number;
  missingAssets?: Record<string, { meta: AssetMeta; key: string }>;
  assetKeys?: Record<string, string>;
  fingerprints?: Record<string, string>;
  workspaceName?: string;
  workspacePrefs?: string;
  workspaceClock?: Clock;
}

const MAX_PREFS_BYTES = 256 * 1024;

export const emptySyncState = (): SyncState => ({
  cursor: 0,
  counter: 0,
  clocks: {},
  uploaded: [],
});

export type BlockReason = 'quota' | 'file' | 'devices' | 'auth' | 'region';

export type SyncStatus =
  | { phase: 'paused'; lastSyncAt: null }
  | { phase: 'idle'; lastSyncAt: number | null; missing?: number }
  | { phase: 'syncing'; downloaded?: number; total?: number }
  | { phase: 'error'; message: string; lastSyncAt: number | null }
  | {
      phase: 'blocked';
      reason: BlockReason;
      detail: Record<string, unknown>;
      lastSyncAt: number | null;
    };

const RETAIN_INTERVAL = 6 * 60 * 60_000;
const VERIFY_INTERVAL = 6 * 60 * 60_000;
const VERIFY_CHUNK = 400;
const MISSING_RETRY_MS = 60_000;
const EDIT_MAX_WAIT_MS = 1_500;
const MAX_ENVELOPE_CHARS = 1_400_000;
const PUSH_ATTEMPTS = 5;
const STALE_RETRY_MS = 750;

class MissingRemoteAsset extends Error {
  constructor() {
    super('remote attachment unavailable');
  }
}

export function blockReason(error: unknown): BlockReason | null {
  if (!(error instanceof ApiError)) return null;
  if (error.code === 'quota_exceeded') return 'quota';
  if (error.code === 'file_too_large') return 'file';
  if (error.code === 'backup_region_blocked' || error.code === 'login_region_blocked')
    return 'region';
  if (error.code === 'device_limit') return 'devices';
  if (error.status === 401 || error.status === 403) return 'auth';
  return null;
}

const envelopeSchema = z.object({
  v: z.literal(1),
  kind: z.enum(['block', 'placement', 'connector', 'workspace']),
  id: z.string().check(z.maxLength(64)),
  value: z.unknown(),
  clock: z.tuple([
    z.int().check(z.nonnegative()),
    z.int().check(z.nonnegative()),
    z.string().check(z.maxLength(64)),
  ]),
  crdt: z.optional(
    z.object({
      l: z.string().check(z.regex(/^[0-9a-f]{16}$/)),
      s: z.string().check(z.maxLength(2_000_000)),
    }),
  ),
  assets: z
    .array(z.object({ meta: assetMetaSchema, key: z.string().check(z.regex(/^[0-9a-f]{64}$/)) }))
    .check(z.maxLength(8)),
});

type Envelope = z.infer<typeof envelopeSchema>;

const SCHEMAS = {
  block: blockSchema,
  placement: placementSchema,
  connector: connectorSchema,
} as const;

function outdate(pending: { at: number }, seen: Clock): void {
  pending.at = Math.max(pending.at, seen[0] + 1);
}

export function compareClocks(a: Clock, b: Clock): number {
  return a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0);
}

export interface SyncEngineDeps {
  readOnly?: boolean;
  collab?: CollabDocs;
  editDelayMs?: () => number;
  store: DocumentStore;
  repository: VaultRepository;
  transport: SyncTransport;
  keys: SyncKeys;
  deviceId: string;
  state: SyncState;
  saveState: (state: SyncState) => Promise<void>;
  commitRemote?: (
    batch: EntityWrite[],
    state: SyncState,
    records: Record<string, CollabRecord | null>,
  ) => Promise<void>;
  beforeSync?: () => Promise<void>;
  workspace?: {
    getName(): string;
    getPrefs?(): unknown;
    setPrefs?(prefs: unknown, updatedAt: number): Promise<void>;
    updatedAt(): number;
    setName(name: string, at: number): Promise<void>;
  };
  now?: () => number;
}

export interface SyncReport {
  pushed: number;
  applied: number;
  conflicts: number;
  merged: number;
  rejected: number;
}

export class SyncEngine {
  private readonly outbox = new Map<
    string,
    { kind: EntityKind; id: string; at: number; base?: Block | null }
  >();
  private status: SyncStatus = { phase: 'idle', lastSyncAt: null };
  private readonly listeners = new Set<() => void>();
  private stopped = false;
  // Kept after a failure: resuming needs the same encryption, whose bytes the server already has in part.
  private unsent: { key: string; bytes: Uint8Array } | null = null;
  private reconciled = false;
  private paused = false;
  private blocked = false;
  private verified = false;
  private forceMissing = false;
  private missingTriedAt = 0;
  private editDeadline: number | null = null;
  private editedWhileRunning = false;
  private running: Promise<SyncReport> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly dispose: () => void;
  private readonly now: () => number;

  constructor(private readonly deps: SyncEngineDeps) {
    this.now = deps.now ?? Date.now;
    this.dispose = deps.store.onCommit((changes, source) => {
      if (source === 'remote') return;
      if (source === 'load') {
        this.enqueueUnknown();
        return;
      }
      for (const change of changes) {
        const key = `${change.kind}:${change.id}`;
        const existing = this.outbox.get(key);
        this.outbox.set(key, {
          kind: change.kind,
          id: change.id,
          at: this.now(),
          base: existing
            ? existing.base
            : change.kind === 'block'
              ? (change.before as Block | null)
              : undefined,
        });
      }
      if (this.running) this.editedWhileRunning = true;
      this.scheduleEdit();
    });
    this.enqueueUnknown();
  }

  getStatus = (): SyncStatus => this.status;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  get pending(): number {
    return this.outbox.size;
  }

  destroy(): void {
    this.stopped = true;
    this.unsent = null;
    this.dispose();
    if (this.timer) clearTimeout(this.timer);
    this.listeners.clear();
  }

  async pause(): Promise<void> {
    this.paused = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await this.running?.catch(() => undefined);
  }

  resume(): void {
    this.paused = false;
    this.blocked = false;
    this.schedule(0);
  }

  unblock(): void {
    if (!this.blocked) return;
    this.blocked = false;
    this.schedule(0);
  }

  get isBlocked(): boolean {
    return this.blocked;
  }

  schedule(delay: number): void {
    if (this.paused || this.stopped || this.blocked) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.sync().catch(() => undefined);
    }, delay);
  }

  private scheduleEdit(): void {
    const delay = this.deps.editDelayMs?.() ?? 1500;
    const now = this.now();
    this.editDeadline ??= now + Math.max(delay, EDIT_MAX_WAIT_MS);
    this.schedule(Math.max(0, Math.min(delay, this.editDeadline - now)));
  }

  sync(options: { force?: boolean } = {}): Promise<SyncReport> {
    if (this.stopped || this.paused) return Promise.reject(new Error('sync stopped'));
    if (options.force) this.forceMissing = true;
    this.running ??= this.run().finally(() => {
      this.running = null;
      const again = this.editedWhileRunning && this.status.phase === 'idle' && this.outbox.size > 0;
      this.editedWhileRunning = false;
      if (again) this.scheduleEdit();
    });
    return this.running;
  }

  private enqueueUnknown(): void {
    const state = this.deps.store.getState();
    const known = new Set(
      Object.keys(this.deps.state.clocks).map((k) => k.slice(k.indexOf('|') + 1)),
    );
    const add = (kind: EntityKind, id: string) => {
      if (!known.has(`${kind}:${id}`)) this.outbox.set(`${kind}:${id}`, { kind, id, at: 0 });
    };
    for (const id of state.blocks.keys()) add('block', id);
    for (const id of state.placements.keys()) add('placement', id);
    for (const id of state.connectors.keys()) add('connector', id);
  }

  private async reconcile(): Promise<void> {
    const state = this.deps.store.getState();
    const keys = new Set([
      ...[...state.blocks.keys()].map((id) => `block:${id}`),
      ...[...state.placements.keys()].map((id) => `placement:${id}`),
      ...[...state.connectors.keys()].map((id) => `connector:${id}`),
      ...Object.keys(this.deps.state.clocks).map((k) => k.slice(k.indexOf('|') + 1)),
    ]);
    for (const key of keys) {
      if (this.outbox.has(key)) continue;
      const split = key.indexOf(':');
      const kind = key.slice(0, split) as EntityKind;
      const id = key.slice(split + 1);
      const value = this.current(kind, id);
      const fingerprint = await sha256Hex(utf8(JSON.stringify(value)));
      this.assertActive();
      if (fingerprint !== this.deps.state.fingerprints?.[key] && !this.outbox.has(key))
        this.outbox.set(key, { kind, id, at: this.now() });
    }
  }

  private setStatus(status: SyncStatus): void {
    this.status = status;
    for (const listener of this.listeners) listener();
  }

  private tick(editedAt: number): Clock {
    this.deps.state.counter += 1;
    return [editedAt > 0 ? editedAt : this.now(), this.deps.state.counter, this.deps.deviceId];
  }

  private current(kind: EntityKind, id: string): unknown {
    const state = this.deps.store.getState();
    if (kind === 'block') return state.blocks.get(id as never) ?? null;
    if (kind === 'placement') return state.placements.get(id as never) ?? null;
    return state.connectors.get(id as never) ?? null;
  }

  private assertActive(): void {
    if (this.stopped) throw new Error('sync stopped');
  }

  private async run(): Promise<SyncReport> {
    const report: SyncReport = { pushed: 0, applied: 0, conflicts: 0, merged: 0, rejected: 0 };
    this.setStatus({ phase: 'syncing' });
    this.editDeadline = null;
    this.editedWhileRunning = false;
    try {
      await this.deps.beforeSync?.();
      if (!this.reconciled) {
        await this.reconcile();
        this.reconciled = true;
      }
      await this.pull(report);
      this.assertActive();
      await this.bestEffort(() => this.fetchMissing());
      if (!this.deps.readOnly) {
        await this.pushLatest(report);
        await this.pushWorkspace();
        this.assertActive();
        await this.bestEffort(() => this.verifyUploads());
        await this.retain();
      }
      this.assertActive();
      await this.deps.saveState(this.deps.state);
      const missing = Object.keys(this.deps.state.missingAssets ?? {}).length;
      this.setStatus({
        phase: 'idle',
        lastSyncAt: this.now(),
        ...(missing > 0 ? { missing } : {}),
      });
      return report;
    } catch (error) {
      const last = 'lastSyncAt' in this.status ? this.status.lastSyncAt : null;
      const reason = blockReason(error);
      if (reason) {
        this.blocked = true;
        this.setStatus({
          phase: 'blocked',
          reason,
          detail: (error as ApiError).detail,
          lastSyncAt: last,
        });
        throw error;
      }
      this.setStatus({
        phase: 'error',
        message: (error as Error).message.slice(0, 160),
        lastSyncAt: last,
      });
      throw error;
    }
  }

  private async pushLatest(report: SyncReport): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.push(report);
      } catch (error) {
        if (!(error instanceof ApiError && error.code === 'stale_ops')) throw error;
        if (attempt >= PUSH_ATTEMPTS) return this.schedule(STALE_RETRY_MS);
        await this.pull(report);
        this.assertActive();
      }
    }
  }

  private async push(report: SyncReport): Promise<void> {
    const prepared: {
      op: { key: string; ct: string; base?: number };
      clockKey: string;
      clock: Clock;
      outKey: string;
      entry: { kind: EntityKind; id: string; at: number };
      fingerprint: string;
    }[] = [];
    for (const [outKey, entry] of [...this.outbox.entries()]) {
      const { kind, id, at } = entry;
      const key = await this.deps.keys.entityKey(kind, id);
      this.assertActive();
      const value = this.current(kind, id);
      const assets = kind === 'block' && value ? await this.uploadAssets(value as Block) : [];
      this.assertActive();
      const clock = this.tick(at);
      const envelope: Envelope = { v: 1, kind, id, value, clock, assets };
      const record =
        kind === 'block' && value ? (this.deps.collab?.record(value as Block) ?? null) : null;
      const shared = record && JSON.stringify(value).length + record.s.length < MAX_ENVELOPE_CHARS;
      if (shared) envelope.crdt = record;
      prepared.push({
        op: {
          key,
          ct: this.deps.keys.sealJson(key, envelope),
          base: this.deps.state.cursor,
        },
        clockKey: `${key}|${kind}:${id}`,
        clock,
        outKey,
        entry,
        fingerprint: await sha256Hex(utf8(JSON.stringify(value))),
      });
    }
    for (let i = 0; i < prepared.length; i += 200) {
      const batch = prepared.slice(i, i + 200);
      this.assertActive();
      await this.deps.transport.push(batch.map((p) => p.op));
      this.assertActive();
      for (const { clockKey, clock, outKey, fingerprint } of batch) {
        this.deps.state.clocks[clockKey] = clock;
        (this.deps.state.fingerprints ??= {})[outKey] = fingerprint;
      }
      await this.deps.saveState(this.deps.state);
      for (const { outKey, entry } of batch)
        if (this.outbox.get(outKey) === entry) this.outbox.delete(outKey);
      report.pushed += batch.length;
    }
  }

  private async pushWorkspace(): Promise<void> {
    const workspace = this.deps.workspace;
    if (!workspace) return;
    const name = workspace.getName();
    const prefs = workspace.getPrefs?.() ?? null;
    const prefsKey = prefs === null ? '' : JSON.stringify(prefs);
    if (prefsKey.length > MAX_PREFS_BYTES) return;
    if (
      name === this.deps.state.workspaceName &&
      prefsKey === (this.deps.state.workspacePrefs ?? '')
    )
      return;
    const key = await this.deps.keys.entityKey('workspace', 'meta');
    const clock = this.tick(workspace.updatedAt());
    const envelope: Envelope = {
      v: 1,
      kind: 'workspace',
      id: 'meta',
      value: prefs === null ? { name } : { name, prefs },
      clock,
      assets: [],
    };
    this.assertActive();
    await this.deps.transport.push([{ key, ct: this.deps.keys.sealJson(key, envelope) }]);
    this.assertActive();
    this.deps.state.workspaceName = name;
    this.deps.state.workspacePrefs = prefsKey;
    this.deps.state.workspaceClock = clock;
    await this.deps.saveState(this.deps.state);
  }

  private async referencedAssets(): Promise<Map<string, string>> {
    const keys = new Map<string, string>();
    for (const block of this.deps.store.getState().blocks.values())
      for (const assetId of assetIdsOf(block.content)) {
        const meta = await this.deps.repository.getAssetMeta(assetId);
        const key = meta
          ? await this.deps.keys.blobKey(meta.sha256)
          : this.deps.state.assetKeys?.[assetId];
        if (key) keys.set(key, assetId);
      }
    return keys;
  }

  private async retain(): Promise<void> {
    const now = this.now();
    if (now - (this.deps.state.retainedAt ?? 0) < RETAIN_INTERVAL) return;
    const keys = await this.referencedAssets();
    this.assertActive();
    await this.deps.transport.retain([...keys.keys()]);
    this.deps.state.retainedAt = now;
  }

  private async bestEffort(step: () => Promise<void>): Promise<void> {
    try {
      await step();
    } catch (error) {
      if (
        this.stopped ||
        (error instanceof ApiError && (error.status === 401 || error.status === 403))
      )
        throw error;
      if (error instanceof ApiError && error.status === 404) this.verified = true;
    }
  }

  private async fetchMissing(): Promise<void> {
    const pending = this.deps.state.missingAssets;
    if (!pending) return;
    const now = this.now();
    if (!this.forceMissing && now - this.missingTriedAt < MISSING_RETRY_MS) return;
    this.forceMissing = false;
    this.missingTriedAt = now;
    for (const [id, { meta, key }] of Object.entries(pending)) {
      this.assertActive();
      try {
        await this.ensureAsset(meta, key);
        delete pending[id];
      } catch (error) {
        if (this.stopped) throw error;
      }
    }
    if (Object.keys(pending).length === 0) delete this.deps.state.missingAssets;
  }

  private async verifyUploads(): Promise<void> {
    const verify = this.deps.transport.verify?.bind(this.deps.transport);
    const now = this.now();
    if (!verify || (this.verified && now - (this.deps.state.verifiedAt ?? 0) < VERIFY_INTERVAL))
      return;
    const keys = [...(await this.referencedAssets()).entries()];
    for (let i = 0; i < keys.length; i += VERIFY_CHUNK) {
      this.assertActive();
      const chunk = keys.slice(i, i + VERIFY_CHUNK);
      const missing = new Set(await verify(chunk.map(([key]) => key)));
      for (const [key, assetId] of chunk) {
        if (!missing.has(key)) continue;
        this.deps.state.uploaded = this.deps.state.uploaded.filter((k) => k !== key);
        const blob = await this.deps.repository.getAsset(assetId as AssetId);
        if (!blob) continue;
        await this.uploadBlob(key, blob);
        this.deps.state.uploaded.push(key);
      }
    }
    this.verified = true;
    this.deps.state.verifiedAt = now;
  }

  private async uploadBlob(key: string, blob: Blob): Promise<void> {
    const bytes =
      this.unsent?.key === key
        ? this.unsent.bytes
        : this.deps.keys.sealBytes(key, new Uint8Array(await blob.arrayBuffer()));
    this.assertActive();
    this.unsent = { key, bytes };
    await this.deps.transport.putBlob(key, bytes, () => this.assertActive());
    this.unsent = null;
  }

  private async uploadAssets(block: Block): Promise<Envelope['assets']> {
    const result: Envelope['assets'] = [];
    for (const assetId of assetIdsOf(block.content)) {
      const meta = await this.deps.repository.getAssetMeta(assetId);
      if (!meta) throw new Error('local attachment unavailable');
      const key = await this.deps.keys.blobKey(meta.sha256);
      if (!this.deps.state.uploaded.includes(key)) {
        const blob = await this.deps.repository.getAsset(assetId);
        if (!blob) throw new Error('local attachment unavailable');
        await this.uploadBlob(key, blob);
        this.deps.state.uploaded.push(key);
      }
      result.push({ meta, key });
    }
    return result;
  }

  private async pull(report: SyncReport): Promise<void> {
    for (;;) {
      const page = await this.deps.transport.pull(this.deps.state.cursor);
      this.assertActive();
      const next = structuredClone(this.deps.state);
      const changes: Change[] = [];
      const observedPending = new Map<
        string,
        { kind: EntityKind; id: string; at: number } | undefined
      >();
      const removePending = new Map<string, { kind: EntityKind; id: string; at: number }>();
      const live = new Set<string>();
      const settled: { id: string; record: CollabRecord }[] = [];
      let downloaded = 0;
      let total = 0;
      for (const op of page.ops) {
        let envelope: Envelope;
        try {
          envelope = envelopeSchema.parse(this.deps.keys.openJson(op.key, op.ct));
        } catch {
          report.rejected++;
          continue;
        }
        const clockKey = `${op.key}|${envelope.kind}:${envelope.id}`;
        if ((await this.deps.keys.entityKey(envelope.kind, envelope.id)) !== op.key) {
          report.rejected++;
          continue;
        }
        this.assertActive();
        if (envelope.kind === 'workspace') {
          const parsedName = z
            .object({ name: z.string().check(z.maxLength(240)), prefs: z.optional(z.unknown()) })
            .safeParse(envelope.value);
          if (!parsedName.success || envelope.id !== 'meta' || envelope.assets.length > 0) {
            report.rejected++;
            continue;
          }
          if (next.workspaceClock && compareClocks(envelope.clock, next.workspaceClock) <= 0)
            continue;
          const workspace = this.deps.workspace;
          const localPrefs = JSON.stringify(workspace?.getPrefs?.() ?? null);
          const localPending =
            next.workspaceClock &&
            workspace &&
            (workspace.getName() !== next.workspaceName ||
              (workspace.getPrefs && localPrefs !== (next.workspacePrefs || 'null'))) &&
            workspace.updatedAt() > envelope.clock[0];
          if (workspace && !localPending) {
            await workspace.setName(parsedName.data.name, envelope.clock[0]);
            this.assertActive();
            next.workspaceName = parsedName.data.name;
            const incoming = parsedName.data.prefs;
            if (incoming !== undefined && workspace.setPrefs) {
              const raw = JSON.stringify(incoming);
              if (raw.length <= MAX_PREFS_BYTES) {
                await workspace.setPrefs(incoming, envelope.clock[0]);
                this.assertActive();
                next.workspacePrefs = raw;
              }
            }
          }
          next.workspaceClock = envelope.clock;
          next.counter = Math.max(next.counter, envelope.clock[1]);
          continue;
        }
        const known = next.clocks[clockKey];
        const newer = !known || compareClocks(envelope.clock, known) > 0;
        const shared = envelope.kind === 'block' && Boolean(envelope.crdt && this.deps.collab);
        if (!newer && !shared) continue;
        const parsed =
          envelope.value === null
            ? { success: true as const, data: null }
            : SCHEMAS[envelope.kind].safeParse(envelope.value);
        if (!parsed.success) {
          report.rejected++;
          continue;
        }
        const outKey = `${envelope.kind}:${envelope.id}`;
        if (shared && parsed.data) {
          const outcome = this.mergeShared(
            parsed.data as Block,
            envelope.crdt!,
            envelope.clock,
            newer,
            removePending,
          );
          if (outcome) {
            live.add(envelope.id);
            observedPending.set(outKey, this.outbox.get(outKey));
            next.clocks[clockKey] = newer ? envelope.clock : known!;
            next.counter = Math.max(next.counter, envelope.clock[1]);
            (next.fingerprints ??= {})[outKey] = await sha256Hex(utf8(JSON.stringify(parsed.data)));
            if (outcome.replaced) {
              report.merged++;
              await this.preserve(outcome.replaced);
            }
            if (outcome.changed) report.applied++;
            continue;
          }
        }
        if (!newer) continue;
        if (shared && parsed.data) settled.push({ id: envelope.id, record: envelope.crdt! });
        const pendingLocal = this.outbox.get(outKey);
        observedPending.set(outKey, pendingLocal);
        let merged: Block | null = null;
        if (pendingLocal && envelope.kind === 'block' && pendingLocal.base && parsed.data) {
          const local = this.deps.store.getState().blocks.get(envelope.id as never);
          merged = local ? mergeBlocks(pendingLocal.base, local, parsed.data as Block) : null;
          if (merged && local) {
            report.merged++;
            await this.preserve(local);
            pendingLocal.base = parsed.data as Block;
            outdate(pendingLocal, envelope.clock);
          }
        }
        if (pendingLocal && !merged) {
          report.conflicts++;
          const localClock: Clock = [pendingLocal.at, next.counter + 1, this.deps.deviceId];
          if (compareClocks(envelope.clock, localClock) < 0) {
            next.clocks[clockKey] = envelope.clock;
            next.counter = Math.max(next.counter, envelope.clock[1]);
            if (envelope.kind === 'block' && parsed.data) await this.preserve(parsed.data as Block);
            continue;
          }
          await this.preserveLocal(envelope.kind, envelope.id);
          removePending.set(outKey, pendingLocal);
        } else if (
          !pendingLocal &&
          known &&
          known[2] === this.deps.deviceId &&
          envelope.kind === 'block'
        ) {
          const local = this.deps.store.getState().blocks.get(envelope.id as never);
          const incoming = parsed.data as Block | null;
          if (local && JSON.stringify(local.content) !== JSON.stringify(incoming?.content))
            await this.preserve(local);
        }
        total += envelope.assets.length;
        for (const asset of envelope.assets) {
          (next.assetKeys ??= {})[asset.meta.id] = asset.key;
          this.setStatus({ phase: 'syncing', downloaded, total });
          try {
            await this.ensureAsset(asset.meta, asset.key);
          } catch (error) {
            if (!(error instanceof MissingRemoteAsset)) throw error;
            (next.missingAssets ??= {})[asset.meta.id] = { meta: asset.meta, key: asset.key };
          }
          downloaded++;
          this.setStatus({ phase: 'syncing', downloaded, total });
        }
        (next.fingerprints ??= {})[outKey] = await sha256Hex(utf8(JSON.stringify(parsed.data)));
        const before = this.current(envelope.kind, envelope.id);
        changes.push({
          kind: envelope.kind,
          id: envelope.id,
          before,
          after: merged ?? parsed.data,
        } as Change);
        next.clocks[clockKey] = envelope.clock;
        next.counter = Math.max(next.counter, envelope.clock[1]);
        report.applied++;
      }
      this.assertActive();
      if (page.ops.length > 0) next.cursor = page.ops[page.ops.length - 1]!.seq;
      const batch = changes.map((c) => ({ kind: c.kind, id: c.id, value: c.after }) as EntityWrite);
      for (const id of live)
        batch.push({ kind: 'block', id, value: this.current('block', id) as Block | null });
      const records = this.deps.collab?.take() ?? {};
      if (this.deps.commitRemote) await this.deps.commitRemote(batch, next, records);
      else {
        await this.deps.repository.write(batch);
        await this.deps.saveState(next);
      }
      this.assertActive();
      Object.assign(this.deps.state, next);
      for (const [key, entry] of removePending)
        if (this.outbox.get(key) === entry) this.outbox.delete(key);
      const currentChanges = changes.filter(
        (c) =>
          this.outbox.get(`${c.kind}:${c.id}`) === observedPending.get(`${c.kind}:${c.id}`) ||
          (!this.outbox.has(`${c.kind}:${c.id}`) && removePending.has(`${c.kind}:${c.id}`)),
      );
      const overridden = changes.filter((c) => !currentChanges.includes(c));
      if (overridden.length > 0)
        await this.deps.repository.write(
          overridden.map(
            (c) => ({ kind: c.kind, id: c.id, value: this.current(c.kind, c.id) }) as EntityWrite,
          ),
        );
      if (currentChanges.length > 0)
        this.deps.store.commit('sync', currentChanges, { remote: true, record: false });
      for (const { id, record } of settled) {
        const block = this.current('block', id) as Block | null;
        if (block) this.deps.collab?.settle(id, record, block);
      }
      if (!page.more) break;
    }
  }

  private mergeShared(
    incoming: Block,
    record: CollabRecord,
    clock: Clock,
    newer: boolean,
    removePending: Map<string, { kind: EntityKind; id: string; at: number }>,
  ): { changed: boolean; replaced: Block | null } | null {
    const outKey = `block:${incoming.id}`;
    this.deps.collab?.prepare(incoming.id);
    const local = this.deps.store.getState().blocks.get(incoming.id);
    if (!local || !this.deps.collab) return null;
    const pending = this.outbox.get(outKey);
    const base = pending?.base ?? null;
    const content = this.deps.collab.receive({
      local,
      incoming,
      record,
      pending: Boolean(pending),
      newer,
      base,
    });
    if (!content) return null;
    const merged = mergeFields(base, local, incoming, content, newer);
    const changed = JSON.stringify(merged) !== JSON.stringify(local);
    if (changed)
      this.deps.store.commit(
        'sync',
        [{ kind: 'block', id: local.id, before: local, after: merged }],
        { remote: true, record: false },
      );
    if (pending) {
      if (JSON.stringify(merged) === JSON.stringify(incoming)) removePending.set(outKey, pending);
      else {
        pending.base = incoming;
        outdate(pending, clock);
      }
    }
    return { changed, replaced: pending && changed ? local : null };
  }

  private async preserveLocal(kind: EntityKind, id: string): Promise<void> {
    if (kind !== 'block') return;
    const local = this.deps.store.getState().blocks.get(id as never);
    if (local) await this.preserve(local);
  }

  private async preserve(block: Block): Promise<void> {
    await this.deps.repository.putRevision(
      { id: newRevisionId(), blockId: block.id, content: block.content, createdAt: this.now() },
      50,
    );
  }

  private async ensureAsset(meta: AssetMeta, key: string): Promise<void> {
    const existing = await this.deps.repository.getAssetMeta(meta.id);
    if (existing?.sha256 === meta.sha256 && (await this.deps.repository.getAsset(meta.id))) return;
    const sealed = await this.deps.transport.getBlob(key);
    if (!sealed) throw new MissingRemoteAsset();
    const bytes = this.deps.keys.openBytes(key, sealed);
    if (bytes.byteLength !== meta.size || (await sha256Hex(bytes)) !== meta.sha256)
      throw new Error('asset checksum mismatch');
    this.assertActive();
    await this.deps.repository.putAsset(meta, new Blob([bytes as BlobPart], { type: meta.mime }));
  }
}
