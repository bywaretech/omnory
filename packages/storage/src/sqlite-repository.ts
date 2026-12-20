import { wrapLocalCopy } from './local-copy';
import type {
  EntityWrite,
  LoadedVault,
  QuarantinedRecord,
  VaultRestoreBatch,
} from '@omnory/application';
import type { Keyring } from '@omnory/crypto';
import {
  assetMetaSchema,
  DomainError,
  revisionSchema,
  SCHEMA_VERSION,
  type AssetId,
  type AssetMeta,
  type BlockId,
  type Revision,
} from '@omnory/domain';
import { plainCodec, type RecordCodec, type StoredRecord, type StoredBlob } from './codec';
import type { SystemInfo } from './idb-repository';
import type { PersistentVaultRepository } from './persistent';
import {
  STORE_NAMES,
  type RawRow,
  type RecordDriver,
  type RecordMutation,
  type RecordSnapshot,
  type StoreName,
} from './record-driver';
import { validateBlocks, validateConnectors, validatePlacements, validateWith } from './validate';

const ENTITY_STORES = {
  block: 'blocks',
  placement: 'placements',
  connector: 'connectors',
} as const;
const CONTENT = STORE_NAMES.filter((s) => s !== 'system' && s !== 'meta');
const put = (store: StoreName, key: string, value: unknown): RecordMutation => ({
  op: 'put',
  row: { store, key, value },
});
const values = (snapshot: RecordSnapshot, store: StoreName): StoredRecord[] =>
  snapshot.rows.filter((r) => r.store === store).map((r) => r.value as StoredRecord);

export class SqliteVaultRepository implements PersistentVaultRepository {
  readonly kind = 'sqlite' as const;
  private codec = plainCodec;
  private tail: Promise<unknown> = Promise.resolve();
  private closed = false;

  private constructor(private readonly driver: RecordDriver) {}

  static async open(
    driver: RecordDriver,
    migrate: () => Promise<RawRow[]>,
  ): Promise<SqliteVaultRepository> {
    const snapshot = await driver.read([{ store: 'system' }]);
    if (snapshot.rows.length === 0) {
      const original = await migrate();
      if (!original.some((r) => r.store === 'system' && r.key === 'schemaVersion'))
        throw new DomainError('storage.corrupted');
      await driver.commit(
        original.map((row) => ({ op: 'add', row })),
        snapshot.revision,
      );
    }
    const repo = new SqliteVaultRepository(driver);
    const info = await repo.system();
    if (info.schemaVersion > SCHEMA_VERSION)
      throw new DomainError('storage.futureVersion', {
        found: info.schemaVersion,
        supported: SCHEMA_VERSION,
      });
    return repo;
  }

  async wrapLocalCopy(bytes: Uint8Array): Promise<Uint8Array> {
    const codec = this.codec;
    const keyring = (await this.system()).keyring;
    const result = await wrapLocalCopy(bytes, codec, keyring);
    if (codec !== this.codec) throw new DomainError('vault.locked');
    return result;
  }

  close(): void {
    this.closed = true;
    this.lock();
  }
  lock(): void {
    this.codec = plainCodec;
  }
  useCodec(codec: RecordCodec): void {
    this.codec = codec;
  }
  get isSealed(): boolean {
    return this.codec.sealed;
  }

  private async read(store: StoreName, key?: string): Promise<RawRow[]> {
    if (this.closed) throw new DomainError('storage.unavailable');
    return (await this.driver.read([{ store, key }])).rows;
  }

  private mutate(run: (codec: RecordCodec) => Promise<void>): Promise<void> {
    const codec = this.codec;
    const task = this.tail.then(async () => {
      if (this.closed || codec !== this.codec) throw new DomainError('vault.locked');
      await run(codec);
    });
    this.tail = task.catch(() => undefined);
    return task;
  }

  async system(): Promise<SystemInfo> {
    const rows = await this.read('system');
    const get = (key: string) => rows.find((r) => r.key === key)?.value;
    const version = get('schemaVersion');
    const created = get('createdAt');
    if (typeof version !== 'number' || typeof created !== 'number')
      throw new DomainError('storage.corrupted');
    return {
      schemaVersion: version,
      createdAt: created,
      keyring: (get('keyring') as Keyring | undefined) ?? null,
    };
  }

  async load(): Promise<LoadedVault> {
    const snapshot = await this.driver.read(
      ['blocks', 'placements', 'connectors'].map((store) => ({ store: store as StoreName })),
    );
    const quarantined: QuarantinedRecord[] = [];
    const decode = (store: StoreName) =>
      values(snapshot, store).flatMap((record) => {
        try {
          return [{ id: record.id, value: this.codec.decode(store, record) }];
        } catch {
          quarantined.push({ store, id: record.id, reason: 'unreadable' });
          return [];
        }
      });
    const b = validateBlocks(decode('blocks'));
    const p = validatePlacements(decode('placements'));
    const c = validateConnectors(decode('connectors'));
    return {
      snapshot: { blocks: b.values, placements: p.values, connectors: c.values },
      quarantined: [...quarantined, ...b.quarantined, ...p.quarantined, ...c.quarantined],
    };
  }

  write(batch: readonly EntityWrite[], meta: Record<string, unknown> = {}): Promise<void> {
    return this.mutate(async (codec) => {
      await this.driver.commit([
        ...Object.entries(meta).map(([key, value]) =>
          put('meta', key, codec.encode('meta', key, value)),
        ),
        ...batch.map((e): RecordMutation =>
          e.value === null
            ? { op: 'delete', store: ENTITY_STORES[e.kind], key: e.id }
            : put(ENTITY_STORES[e.kind], e.id, codec.encode(ENTITY_STORES[e.kind], e.id, e.value)),
        ),
      ]);
    });
  }

  putAsset(meta: AssetMeta, data: Blob): Promise<void> {
    return this.mutate(async (codec) => {
      const payload = await codec.encodeBlob(meta.id, data);
      const record = {
        ...codec.encode('assets', meta.id, meta),
        lookup: await codec.lookupKey(meta.sha256),
      };
      if (codec !== this.codec) throw new DomainError('vault.locked');
      await this.driver.commit([
        put('assets', meta.id, record),
        put('assetData', meta.id, { id: meta.id, ...payload }),
      ]);
    });
  }

  async getAssetMeta(id: AssetId): Promise<AssetMeta | null> {
    const row = (await this.read('assets', id))[0];
    if (!row) return null;
    const parsed = assetMetaSchema.safeParse(
      this.codec.decode('assets', row.value as StoredRecord),
    );
    return parsed.success ? parsed.data : null;
  }

  async getAsset(id: AssetId): Promise<Blob | null> {
    const snapshot = await this.driver.read([
      { store: 'assets', key: id },
      { store: 'assetData', key: id },
    ]);
    const meta = snapshot.rows.find((r) => r.store === 'assets');
    const data = snapshot.rows.find((r) => r.store === 'assetData');
    if (!meta || !data) return null;
    const parsed = assetMetaSchema.parse(this.codec.decode('assets', meta.value as StoredRecord));
    return this.codec.decodeBlob(id, data.value as StoredBlob, parsed.mime);
  }

  async findAssetBySha(sha256: string): Promise<AssetMeta | null> {
    const lookup = await this.codec.lookupKey(sha256);
    const rows = (await this.driver.read([{ store: 'assets', index: 'lookup', value: lookup }]))
      .rows;
    const row = rows.find((r) => (r.value as { lookup: string }).lookup === lookup);
    return row
      ? assetMetaSchema.parse(this.codec.decode('assets', row.value as StoredRecord))
      : null;
  }

  async listAssets(): Promise<AssetMeta[]> {
    return validateWith(
      'assets',
      assetMetaSchema,
      (await this.read('assets')).map((r) => ({
        id: r.key,
        value: this.safeDecode('assets', r.value as StoredRecord),
      })),
    ).values;
  }

  deleteAssets(ids: readonly AssetId[]): Promise<void> {
    return this.mutate(async () =>
      this.driver.commit(
        ids.flatMap((key) => [
          { op: 'delete' as const, store: 'assets' as const, key },
          { op: 'delete' as const, store: 'assetData' as const, key },
        ]),
      ),
    );
  }

  putRevision(revision: Revision, keep: number): Promise<void> {
    return this.mutate(async (codec) => {
      const snapshot = await this.driver.read([
        { store: 'revisions', index: 'blockId', value: revision.blockId },
      ]);
      const rows = snapshot.rows.filter(
        (r) =>
          (r.value as { blockId: string }).blockId === revision.blockId && r.key !== revision.id,
      );
      const stale = rows
        .sort(
          (a, b) =>
            (b.value as { createdAt: number }).createdAt -
            (a.value as { createdAt: number }).createdAt,
        )
        .slice(Math.max(0, keep - 1));
      await this.driver.commit(
        [
          put('revisions', revision.id, {
            ...codec.encode('revisions', revision.id, revision),
            blockId: revision.blockId,
            createdAt: revision.createdAt,
          }),
          ...stale.map((r): RecordMutation => ({ op: 'delete', store: 'revisions', key: r.key })),
        ],
        snapshot.revision,
      );
    });
  }

  async listRevisions(blockId: BlockId): Promise<Revision[]> {
    const rows = (
      await this.driver.read([{ store: 'revisions', index: 'blockId', value: blockId }])
    ).rows;
    return validateWith(
      'revisions',
      revisionSchema,
      rows.map((r) => ({
        id: r.key,
        value: this.safeDecode('revisions', r.value as StoredRecord),
      })),
    ).values.sort((a, b) => b.createdAt - a.createdAt);
  }
  async listAllRevisions(): Promise<Revision[]> {
    return validateWith(
      'revisions',
      revisionSchema,
      (await this.read('revisions')).map((r) => ({
        id: r.key,
        value: this.safeDecode('revisions', r.value as StoredRecord),
      })),
    ).values;
  }
  deleteRevisions(blockIds: readonly BlockId[]): Promise<void> {
    return this.mutate(async () => {
      const snapshot = await this.driver.read([{ store: 'revisions' }]);
      await this.driver.commit(
        snapshot.rows
          .filter((r) => blockIds.includes((r.value as { blockId: BlockId }).blockId))
          .map((r) => ({ op: 'delete', store: 'revisions', key: r.key })),
        snapshot.revision,
      );
    });
  }
  async getMeta<T>(key: string): Promise<T | undefined> {
    const row = (await this.read('meta', key))[0];
    return row ? (this.codec.decode('meta', row.value as StoredRecord) as T) : undefined;
  }
  setMeta(key: string, value: unknown): Promise<void> {
    return this.mutate(async (codec) =>
      this.driver.commit([put('meta', key, codec.encode('meta', key, value))]),
    );
  }
  setKeyring(keyring: Keyring | null): Promise<void> {
    return this.mutate(async () => this.driver.commit([put('system', 'keyring', keyring)]));
  }

  restore(batch: VaultRestoreBatch): Promise<void> {
    return this.mutate(async (codec) => {
      const snapshot = await this.driver.read([{ store: 'assets' }]);
      const operations: RecordMutation[] = batch.replace
        ? CONTENT.map((store) => ({ op: 'clear', store }))
        : [];
      for (const [store, entities] of [
        ['blocks', batch.snapshot.blocks],
        ['placements', batch.snapshot.placements],
        ['connectors', batch.snapshot.connectors],
      ] as const)
        for (const value of entities)
          operations.push({
            op: 'add',
            row: { store, key: value.id, value: codec.encode(store, value.id, value) },
          });
      for (const value of batch.revisions)
        operations.push({
          op: 'add',
          row: {
            store: 'revisions',
            key: value.id,
            value: {
              ...codec.encode('revisions', value.id, value),
              blockId: value.blockId,
              createdAt: value.createdAt,
            },
          },
        });
      for (const { meta, data } of batch.assets) {
        const existing = !batch.replace && snapshot.rows.find((r) => r.key === meta.id);
        if (
          existing &&
          assetMetaSchema.parse(codec.decode('assets', existing.value as StoredRecord)).sha256 !==
            meta.sha256
        )
          throw new DomainError('backup.invalid', { reason: 'asset ID collision' });
        if (!existing)
          operations.push(
            put('assets', meta.id, {
              ...codec.encode('assets', meta.id, meta),
              lookup: await codec.lookupKey(meta.sha256),
            }),
          );
        operations.push(
          put('assetData', meta.id, { id: meta.id, ...(await codec.encodeBlob(meta.id, data)) }),
        );
      }
      for (const [key, value] of Object.entries(batch.meta))
        operations.push(put('meta', key, codec.encode('meta', key, value)));
      if (codec !== this.codec) throw new DomainError('vault.locked');
      await this.driver.commit(operations, snapshot.revision);
    });
  }

  reencode(next: RecordCodec, keyring: Keyring | null): Promise<void> {
    return this.mutate(async (current) => {
      const snapshot = await this.driver.read(STORE_NAMES.map((store) => ({ store })));
      const metadata = new Map(
        values(snapshot, 'assets').map((r) => [
          r.id,
          assetMetaSchema.parse(current.decode('assets', r)),
        ]),
      );
      const operations: RecordMutation[] = [];
      for (const row of snapshot.rows) {
        if (row.store === 'system') continue;
        if (row.store === 'assetData') {
          const data = current.decodeBlob(
            row.key,
            row.value as StoredBlob,
            metadata.get(row.key)?.mime ?? 'application/octet-stream',
          );
          operations.push(
            put(row.store, row.key, { id: row.key, ...(await next.encodeBlob(row.key, data)) }),
          );
        } else {
          const record = row.value as StoredRecord & { blockId?: string; createdAt?: number };
          const value = current.decode(row.store, record);
          operations.push(
            put(row.store, row.key, {
              ...next.encode(row.store, row.key, value),
              ...(row.store === 'revisions'
                ? { blockId: record.blockId, createdAt: record.createdAt }
                : {}),
              ...(row.store === 'assets'
                ? { lookup: await next.lookupKey((value as AssetMeta).sha256) }
                : {}),
            }),
          );
        }
      }
      operations.push(put('system', 'keyring', keyring));
      if (current !== this.codec) throw new DomainError('vault.locked');
      await this.driver.commit(operations, snapshot.revision);
      if (current !== this.codec) throw new DomainError('vault.locked');
      this.codec = next;
    });
  }

  private safeDecode(store: string, value: StoredRecord): unknown {
    try {
      return this.codec.decode(store, value);
    } catch {
      return undefined;
    }
  }
}
