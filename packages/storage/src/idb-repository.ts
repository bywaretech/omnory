import { wrapLocalCopy } from './local-copy';
import type { RawRow } from './record-driver';
import type {
  EntityWrite,
  LoadedVault,
  QuarantinedRecord,
  VaultRepository,
  VaultRestoreBatch,
} from '@omnory/application';
import type { Keyring } from '@omnory/crypto';
import {
  type AssetId,
  type AssetMeta,
  assetMetaSchema,
  type BlockId,
  DomainError,
  type Revision,
  revisionSchema,
  SCHEMA_VERSION,
} from '@omnory/domain';
import { type DBSchema, type IDBPDatabase, openDB } from 'idb';
import { plainCodec, type RecordCodec, type StoredRecord } from './codec';
import { validateBlocks, validateConnectors, validatePlacements, validateWith } from './validate';

const DB_VERSION = 1;
const ENTITY_STORES = {
  block: 'blocks',
  placement: 'placements',
  connector: 'connectors',
} as const;
const SEALABLE_STORES = [
  'blocks',
  'placements',
  'connectors',
  'revisions',
  'assets',
  'meta',
] as const;
type SealableStore = (typeof SEALABLE_STORES)[number];

export interface SystemInfo {
  schemaVersion: number;
  createdAt: number;
  keyring: Keyring | null;
}

type RevisionRecord = StoredRecord & { blockId: string; createdAt: number };
type AssetRecord = StoredRecord & { lookup: string };

interface OmnorySchema extends DBSchema {
  system: { key: string; value: unknown };
  meta: { key: string; value: StoredRecord };
  blocks: { key: string; value: StoredRecord };
  placements: { key: string; value: StoredRecord };
  connectors: { key: string; value: StoredRecord };
  revisions: { key: string; value: RevisionRecord; indexes: { byBlock: string } };
  assets: { key: string; value: AssetRecord; indexes: { byLookup: string } };
  assetData: { key: string; value: { id: string; data: Blob | Uint8Array; sealed?: boolean } };
}

function mapError(error: unknown): DomainError {
  if (error instanceof DomainError) return error;
  const name = (error as { name?: string } | null)?.name;
  if (name === 'QuotaExceededError')
    return new DomainError('storage.quota', undefined, { cause: error });
  return new DomainError('storage.unavailable', undefined, { cause: error });
}

export class IdbVaultRepository implements VaultRepository {
  readonly kind = 'indexeddb' as const;
  private codec: RecordCodec = plainCodec;

  private constructor(private readonly db: IDBPDatabase<OmnorySchema>) {}

  static async open(name = 'omnory'): Promise<IdbVaultRepository> {
    if (typeof indexedDB === 'undefined') throw new DomainError('storage.unavailable');
    try {
      const db = await openDB<OmnorySchema>(name, DB_VERSION, {
        upgrade(database, oldVersion) {
          if (oldVersion < 1) {
            database.createObjectStore('system');
            database.createObjectStore('meta', { keyPath: 'id' });
            database.createObjectStore('blocks', { keyPath: 'id' });
            database.createObjectStore('placements', { keyPath: 'id' });
            database.createObjectStore('connectors', { keyPath: 'id' });
            database
              .createObjectStore('revisions', { keyPath: 'id' })
              .createIndex('byBlock', 'blockId');
            database
              .createObjectStore('assets', { keyPath: 'id' })
              .createIndex('byLookup', 'lookup');
            database.createObjectStore('assetData', { keyPath: 'id' });
          }
        },
        blocking() {
          db.close();
        },
      });
      const repository = new IdbVaultRepository(db);
      await repository.ensureSystem();
      return repository;
    } catch (error) {
      throw mapError(error);
    }
  }

  async exportRaw(): Promise<RawRow[]> {
    const stores = ['system', ...SEALABLE_STORES, 'assetData'] as const;
    const tx = this.db.transaction([...stores], 'readonly');
    const groups = await Promise.all(
      stores.map(async (store) => {
        const values = await tx.objectStore(store).getAll();
        const keys = await tx.objectStore(store).getAllKeys();
        return values.map((value, i) => ({ store, key: String(keys[i]), value }));
      }),
    );
    await tx.done;
    return groups.flat();
  }

  async wrapLocalCopy(bytes: Uint8Array): Promise<Uint8Array> {
    const codec = this.codec;
    const keyring = (await this.system()).keyring;
    const result = await wrapLocalCopy(bytes, codec, keyring);
    if (codec !== this.codec) throw new DomainError('vault.locked');
    return result;
  }

  close(): void {
    this.db.close();
  }

  get isSealed(): boolean {
    return this.codec.sealed;
  }

  useCodec(codec: RecordCodec): void {
    this.codec = codec;
  }

  lock(): void {
    this.codec = plainCodec;
  }

  async system(): Promise<SystemInfo> {
    const [schemaVersion, createdAt, keyring] = await Promise.all([
      this.db.get('system', 'schemaVersion'),
      this.db.get('system', 'createdAt'),
      this.db.get('system', 'keyring'),
    ]);
    return {
      schemaVersion: typeof schemaVersion === 'number' ? schemaVersion : SCHEMA_VERSION,
      createdAt: typeof createdAt === 'number' ? createdAt : Date.now(),
      keyring: (keyring as Keyring | undefined) ?? null,
    };
  }

  private async ensureSystem(): Promise<void> {
    const version = await this.db.get('system', 'schemaVersion');
    if (typeof version === 'number' && version > SCHEMA_VERSION) {
      throw new DomainError('storage.futureVersion', { found: version, supported: SCHEMA_VERSION });
    }
    if (version === undefined) {
      const tx = this.db.transaction('system', 'readwrite', { durability: 'strict' });
      await Promise.all([
        tx.store.put(SCHEMA_VERSION, 'schemaVersion'),
        tx.store.put(Date.now(), 'createdAt'),
        tx.done,
      ]);
    }
  }

  async load(): Promise<LoadedVault> {
    try {
      const tx = this.db.transaction(['blocks', 'placements', 'connectors'], 'readonly');
      const [blocks, placements, connectors] = await Promise.all([
        tx.objectStore('blocks').getAll(),
        tx.objectStore('placements').getAll(),
        tx.objectStore('connectors').getAll(),
        tx.done,
      ]);
      const quarantined: QuarantinedRecord[] = [];
      const decode = (store: string, records: StoredRecord[]) => {
        const out: { id: string; value: unknown }[] = [];
        for (const record of records) {
          try {
            out.push({ id: record.id, value: this.codec.decode(store, record) });
          } catch {
            quarantined.push({ store, id: String(record.id), reason: 'unreadable' });
          }
        }
        return out;
      };
      const b = validateBlocks(decode('blocks', blocks));
      const p = validatePlacements(decode('placements', placements));
      const c = validateConnectors(decode('connectors', connectors));
      return {
        snapshot: { blocks: b.values, placements: p.values, connectors: c.values },
        quarantined: [...quarantined, ...b.quarantined, ...p.quarantined, ...c.quarantined],
      };
    } catch (error) {
      throw mapError(error);
    }
  }

  async write(batch: readonly EntityWrite[], meta: Record<string, unknown> = {}): Promise<void> {
    if (batch.length === 0 && Object.keys(meta).length === 0) return;
    const encoded = batch.map((entry) => ({
      store: ENTITY_STORES[entry.kind],
      id: entry.id,
      record:
        entry.value === null
          ? null
          : this.codec.encode(ENTITY_STORES[entry.kind], entry.id, entry.value),
    }));
    try {
      const tx = this.db.transaction(['blocks', 'placements', 'connectors', 'meta'], 'readwrite', {
        durability: 'strict',
      });
      for (const [key, value] of Object.entries(meta))
        void tx.objectStore('meta').put(this.codec.encode('meta', key, value));
      for (const { store, id, record } of encoded) {
        if (record) void tx.objectStore(store).put(record);
        else void tx.objectStore(store).delete(id);
      }
      await tx.done;
    } catch (error) {
      throw mapError(error);
    }
  }

  async putAsset(meta: AssetMeta, data: Blob): Promise<void> {
    const lookup = await this.codec.lookupKey(meta.sha256);
    const record: AssetRecord = { ...this.codec.encode('assets', meta.id, meta), lookup };
    const payload = await this.codec.encodeBlob(meta.id, data);
    try {
      const tx = this.db.transaction(['assets', 'assetData'], 'readwrite', {
        durability: 'strict',
      });
      void tx.objectStore('assetData').put({ id: meta.id, ...payload });
      void tx.objectStore('assets').put(record);
      await tx.done;
    } catch (error) {
      throw mapError(error);
    }
  }

  async restore(batch: VaultRestoreBatch): Promise<void> {
    try {
      const codec = this.codec;
      const entities = [
        ...batch.snapshot.blocks.map((value) => ({ store: 'blocks' as const, value })),
        ...batch.snapshot.placements.map((value) => ({ store: 'placements' as const, value })),
        ...batch.snapshot.connectors.map((value) => ({ store: 'connectors' as const, value })),
      ].map(({ store, value }) => ({ store, record: codec.encode(store, value.id, value) }));
      const revisions = batch.revisions.map((revision): RevisionRecord => ({
        ...codec.encode('revisions', revision.id, revision),
        blockId: revision.blockId,
        createdAt: revision.createdAt,
      }));
      const assets = [];
      for (const { meta, data } of batch.assets) {
        assets.push({
          meta,
          record: {
            ...codec.encode('assets', meta.id, meta),
            lookup: await codec.lookupKey(meta.sha256),
          },
          payload: { id: meta.id, ...(await codec.encodeBlob(meta.id, data)) },
        });
      }
      const metadata = Object.entries(batch.meta).map(([key, value]) =>
        codec.encode('meta', key, value),
      );
      if (codec !== this.codec) throw new DomainError('vault.locked');
      const stores = [
        'blocks',
        'placements',
        'connectors',
        'assets',
        'assetData',
        'revisions',
        'meta',
      ] as const;
      const tx = this.db.transaction([...stores], 'readwrite', { durability: 'strict' });
      void tx.done.catch(() => undefined);
      try {
        // Encode and read blobs before opening this single atomic write transaction.
        const operations: Promise<unknown>[] = [];
        const track = <T>(promise: Promise<T>): Promise<T> => {
          void promise.catch(() => undefined);
          return promise;
        };
        if (batch.replace)
          for (const store of stores) {
            if (store !== 'meta') operations.push(track(tx.objectStore(store).clear()));
          }
        for (const { store, record } of entities)
          operations.push(track(tx.objectStore(store).add(record)));
        for (const revision of revisions)
          operations.push(track(tx.objectStore('revisions').add(revision)));
        await Promise.all(operations);
        operations.length = 0;
        for (const asset of assets) {
          const existing = await tx.objectStore('assets').get(asset.meta.id);
          if (existing) {
            const previous = assetMetaSchema.parse(codec.decode('assets', existing));
            if (previous.sha256 !== asset.meta.sha256)
              throw new DomainError('backup.invalid', { reason: 'asset ID collision' });
            await tx.objectStore('assetData').put(asset.payload);
          } else {
            await Promise.all([
              track(tx.objectStore('assets').add(asset.record)),
              track(tx.objectStore('assetData').add(asset.payload)),
            ]);
          }
        }
        for (const record of metadata) operations.push(track(tx.objectStore('meta').put(record)));
        await Promise.all([...operations, tx.done]);
      } catch (error) {
        try {
          tx.abort();
        } catch {
          /* transaction already aborted */
        }
        await tx.done.catch(() => undefined);
        throw error;
      }
    } catch (error) {
      throw mapError(error);
    }
  }

  async getAssetMeta(id: AssetId): Promise<AssetMeta | null> {
    const record = await this.db.get('assets', id);
    if (!record) return null;
    const parsed = assetMetaSchema.safeParse(this.codec.decode('assets', record));
    return parsed.success ? parsed.data : null;
  }

  async getAsset(id: AssetId): Promise<Blob | null> {
    const [meta, stored] = await Promise.all([this.getAssetMeta(id), this.db.get('assetData', id)]);
    if (!meta || !stored) return null;
    return this.codec.decodeBlob(id, stored, meta.mime);
  }

  async findAssetBySha(sha256: string): Promise<AssetMeta | null> {
    const lookup = await this.codec.lookupKey(sha256);
    const record = await this.db.getFromIndex('assets', 'byLookup', lookup);
    if (!record) return null;
    const parsed = assetMetaSchema.safeParse(this.codec.decode('assets', record));
    return parsed.success ? parsed.data : null;
  }

  async listAssets(): Promise<AssetMeta[]> {
    const records = await this.db.getAll('assets');
    return validateWith(
      'assets',
      assetMetaSchema,
      records.map((record) => ({ id: record.id, value: this.safeDecode('assets', record) })),
    ).values;
  }

  async deleteAssets(ids: readonly AssetId[]): Promise<void> {
    const tx = this.db.transaction(['assets', 'assetData'], 'readwrite', { durability: 'strict' });
    for (const id of ids) {
      void tx.objectStore('assets').delete(id);
      void tx.objectStore('assetData').delete(id);
    }
    await tx.done;
  }

  async putRevision(revision: Revision, keep: number): Promise<void> {
    const record: RevisionRecord = {
      ...this.codec.encode('revisions', revision.id, revision),
      blockId: revision.blockId,
      createdAt: revision.createdAt,
    };
    const tx = this.db.transaction('revisions', 'readwrite', { durability: 'strict' });
    await tx.store.put(record);
    const keys = await tx.store.index('byBlock').getAllKeys(revision.blockId);
    if (keys.length > keep) {
      const all = await Promise.all(keys.map((key) => tx.store.get(key)));
      const sorted = all
        .filter((r): r is RevisionRecord => Boolean(r))
        .sort((a, b) => a.createdAt - b.createdAt);
      for (const stale of sorted.slice(0, sorted.length - keep)) void tx.store.delete(stale.id);
    }
    await tx.done;
  }

  async listRevisions(blockId: BlockId): Promise<Revision[]> {
    const records = await this.db.getAllFromIndex('revisions', 'byBlock', blockId);
    return validateWith(
      'revisions',
      revisionSchema,
      records.map((record) => ({ id: record.id, value: this.safeDecode('revisions', record) })),
    ).values.sort((a, b) => b.createdAt - a.createdAt);
  }

  async listAllRevisions(): Promise<Revision[]> {
    const records = await this.db.getAll('revisions');
    return validateWith(
      'revisions',
      revisionSchema,
      records.map((record) => ({ id: record.id, value: this.safeDecode('revisions', record) })),
    ).values;
  }

  async deleteRevisions(blockIds: readonly BlockId[]): Promise<void> {
    const tx = this.db.transaction('revisions', 'readwrite', { durability: 'strict' });
    for (const blockId of blockIds) {
      const keys = await tx.store.index('byBlock').getAllKeys(blockId);
      for (const key of keys) void tx.store.delete(key);
    }
    await tx.done;
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    const record = await this.db.get('meta', key);
    if (!record) return undefined;
    return this.safeDecode('meta', record) as T | undefined;
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    await this.db.put('meta', this.codec.encode('meta', key, value));
  }

  async setKeyring(keyring: Keyring | null): Promise<void> {
    if (keyring) await this.db.put('system', keyring, 'keyring');
    else await this.db.delete('system', 'keyring');
  }

  async reencode(next: RecordCodec, keyring: Keyring | null): Promise<void> {
    const current = this.codec;
    const read = this.db.transaction([...SEALABLE_STORES, 'assetData'], 'readonly');
    const snapshot = await Promise.all(
      SEALABLE_STORES.map((store) => read.objectStore(store).getAll()),
    );
    const assetData = await read.objectStore('assetData').getAll();
    await read.done;

    const rewritten = new Map<SealableStore, StoredRecord[]>();
    for (const [i, store] of SEALABLE_STORES.entries()) {
      const out: StoredRecord[] = [];
      for (const record of snapshot[i] as StoredRecord[]) {
        const value = current.decode(store, record);
        const encoded = next.encode(store, record.id, value) as StoredRecord &
          Record<string, unknown>;
        const extra = record as unknown as Record<string, unknown>;
        if (store === 'revisions')
          Object.assign(encoded, { blockId: extra['blockId'], createdAt: extra['createdAt'] });
        if (store === 'assets') {
          Object.assign(encoded, { lookup: await next.lookupKey((value as AssetMeta).sha256) });
        }
        out.push(encoded);
      }
      rewritten.set(store, out);
    }
    const assetRecords = snapshot[SEALABLE_STORES.indexOf('assets')] as StoredRecord[];
    const metaById = new Map(
      assetRecords.map((r) => [r.id, current.decode('assets', r) as AssetMeta]),
    );
    const data: { id: string; data: Blob | Uint8Array; sealed?: boolean }[] = [];
    for (const entry of assetData) {
      const meta = metaById.get(entry.id);
      const blob = current.decodeBlob(entry.id, entry, meta?.mime ?? 'application/octet-stream');
      data.push({ id: entry.id, ...(await next.encodeBlob(entry.id, blob)) });
    }

    try {
      const tx = this.db.transaction([...SEALABLE_STORES, 'assetData', 'system'], 'readwrite', {
        durability: 'strict',
      });
      for (const store of SEALABLE_STORES) {
        const objectStore = tx.objectStore(store);
        void objectStore.clear();
        for (const record of rewritten.get(store) ?? []) void objectStore.put(record as never);
      }
      const dataStore = tx.objectStore('assetData');
      void dataStore.clear();
      for (const entry of data) void dataStore.put(entry);
      if (keyring) void tx.objectStore('system').put(keyring, 'keyring');
      else void tx.objectStore('system').delete('keyring');
      await tx.done;
      this.codec = next;
    } catch (error) {
      throw mapError(error);
    }
  }

  async clearContent(): Promise<void> {
    const stores = [
      'blocks',
      'placements',
      'connectors',
      'revisions',
      'assets',
      'assetData',
    ] as const;
    const tx = this.db.transaction([...stores], 'readwrite', { durability: 'strict' });
    for (const store of stores) void tx.objectStore(store).clear();
    await tx.done;
  }

  private safeDecode(store: string, record: StoredRecord): unknown {
    try {
      return this.codec.decode(store, record);
    } catch {
      return undefined;
    }
  }
}
