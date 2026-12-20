import type {
  AssetId,
  AssetMeta,
  Block,
  BlockId,
  Connector,
  DocumentSnapshot,
  EntityKind,
  EntityMap,
  Placement,
  Revision,
} from '@omnory/domain';

export type EntityWrite = {
  [K in EntityKind]: { kind: K; id: string; value: EntityMap[K] | null };
}[EntityKind];

export interface LoadedVault {
  snapshot: DocumentSnapshot;
  quarantined: QuarantinedRecord[];
}

export interface QuarantinedRecord {
  store: string;
  id: string;
  reason: string;
}

export interface VaultRestoreBatch {
  replace: boolean;
  snapshot: DocumentSnapshot;
  revisions: Revision[];
  assets: { meta: AssetMeta; data: Blob }[];
  meta: Record<string, unknown>;
}

export interface VaultRepository {
  load(): Promise<LoadedVault>;
  write(batch: readonly EntityWrite[], meta?: Record<string, unknown>): Promise<void>;
  restore(batch: VaultRestoreBatch): Promise<void>;
  putAsset(meta: AssetMeta, data: Blob): Promise<void>;
  getAsset(id: AssetId): Promise<Blob | null>;
  getAssetMeta(id: AssetId): Promise<AssetMeta | null>;
  findAssetBySha(sha256: string): Promise<AssetMeta | null>;
  listAssets(): Promise<AssetMeta[]>;
  deleteAssets(ids: readonly AssetId[]): Promise<void>;
  putRevision(revision: Revision, keep: number): Promise<void>;
  listRevisions(blockId: BlockId): Promise<Revision[]>;
  deleteRevisions(blockIds: readonly BlockId[]): Promise<void>;
  getMeta<T>(key: string): Promise<T | undefined>;
  setMeta(key: string, value: unknown): Promise<void>;
}

export interface FullExport {
  blocks: Block[];
  placements: Placement[];
  connectors: Connector[];
  revisions: Revision[];
  assets: AssetMeta[];
}
