import type {
  EntityWrite,
  LoadedVault,
  VaultRepository,
  VaultRestoreBatch,
} from '@omnory/application';
import type {
  AssetId,
  AssetMeta,
  Block,
  BlockId,
  Connector,
  Placement,
  Revision,
} from '@omnory/domain';
import { DomainError } from '@omnory/domain';

export class MemoryVaultRepository implements VaultRepository {
  readonly blocks = new Map<string, Block>();
  readonly placements = new Map<string, Placement>();
  readonly connectors = new Map<string, Connector>();
  readonly assets = new Map<string, { meta: AssetMeta; data: Blob }>();
  readonly revisions = new Map<string, Revision>();
  readonly meta = new Map<string, unknown>();
  failNextWrite: Error | null = null;

  async load(): Promise<LoadedVault> {
    return {
      snapshot: {
        blocks: [...this.blocks.values()].map((v) => structuredClone(v)),
        placements: [...this.placements.values()].map((v) => structuredClone(v)),
        connectors: [...this.connectors.values()].map((v) => structuredClone(v)),
      },
      quarantined: [],
    };
  }

  async write(batch: readonly EntityWrite[], meta: Record<string, unknown> = {}): Promise<void> {
    if (this.failNextWrite) {
      const error = this.failNextWrite;
      this.failNextWrite = null;
      throw error;
    }
    for (const [key, value] of Object.entries(meta)) this.meta.set(key, structuredClone(value));
    for (const entry of batch) {
      const target =
        entry.kind === 'block'
          ? this.blocks
          : entry.kind === 'placement'
            ? this.placements
            : this.connectors;
      if (entry.value === null) target.delete(entry.id);
      else (target as Map<string, unknown>).set(entry.id, structuredClone(entry.value));
    }
  }

  async putAsset(meta: AssetMeta, data: Blob): Promise<void> {
    this.assets.set(meta.id, { meta, data });
  }

  async restore(batch: VaultRestoreBatch): Promise<void> {
    const staged = structuredClone(batch);
    const blocks = batch.replace ? new Map<string, Block>() : new Map(this.blocks);
    const placements = batch.replace ? new Map<string, Placement>() : new Map(this.placements);
    const connectors = batch.replace ? new Map<string, Connector>() : new Map(this.connectors);
    const assets = batch.replace
      ? new Map<string, { meta: AssetMeta; data: Blob }>()
      : new Map(this.assets);
    const revisions = batch.replace ? new Map<string, Revision>() : new Map(this.revisions);
    const meta = new Map(this.meta);
    const add = <T extends { id: string }>(target: Map<string, T>, values: T[]) => {
      for (const value of values) {
        if (target.has(value.id))
          throw new DomainError('backup.invalid', { reason: 'duplicate ID' });
        target.set(value.id, value);
      }
    };
    add(blocks, staged.snapshot.blocks);
    add(placements, staged.snapshot.placements);
    add(connectors, staged.snapshot.connectors);
    add(revisions, staged.revisions);
    for (const asset of staged.assets) {
      const previous = assets.get(asset.meta.id);
      if (previous && previous.meta.sha256 !== asset.meta.sha256)
        throw new DomainError('backup.invalid', { reason: 'asset ID collision' });
      assets.set(asset.meta.id, { meta: previous?.meta ?? asset.meta, data: asset.data });
    }
    for (const [key, value] of Object.entries(staged.meta)) meta.set(key, value);
    if (this.failNextWrite) {
      const error = this.failNextWrite;
      this.failNextWrite = null;
      throw error;
    }
    const publish = <T>(target: Map<string, T>, source: Map<string, T>) => {
      target.clear();
      for (const [key, value] of source) target.set(key, value);
    };
    publish(this.blocks, blocks);
    publish(this.placements, placements);
    publish(this.connectors, connectors);
    publish(this.assets, assets);
    publish(this.revisions, revisions);
    publish(this.meta, meta);
  }

  async getAsset(id: AssetId): Promise<Blob | null> {
    return this.assets.get(id)?.data ?? null;
  }

  async getAssetMeta(id: AssetId): Promise<AssetMeta | null> {
    return this.assets.get(id)?.meta ?? null;
  }

  async findAssetBySha(sha256: string): Promise<AssetMeta | null> {
    for (const { meta } of this.assets.values()) if (meta.sha256 === sha256) return meta;
    return null;
  }

  async listAssets(): Promise<AssetMeta[]> {
    return [...this.assets.values()].map((a) => a.meta);
  }

  async deleteAssets(ids: readonly AssetId[]): Promise<void> {
    for (const id of ids) this.assets.delete(id);
  }

  async putRevision(revision: Revision, keep: number): Promise<void> {
    this.revisions.set(revision.id, revision);
    const own = [...this.revisions.values()]
      .filter((r) => r.blockId === revision.blockId)
      .sort((a, b) => a.createdAt - b.createdAt);
    for (const stale of own.slice(0, Math.max(0, own.length - keep)))
      this.revisions.delete(stale.id);
  }

  async listRevisions(blockId: BlockId): Promise<Revision[]> {
    return [...this.revisions.values()]
      .filter((r) => r.blockId === blockId)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async deleteRevisions(blockIds: readonly BlockId[]): Promise<void> {
    for (const r of [...this.revisions.values()])
      if (blockIds.includes(r.blockId)) this.revisions.delete(r.id);
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    return this.meta.get(key) as T | undefined;
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    this.meta.set(key, structuredClone(value));
  }
}
