import { fromBase64, toBase64 } from '@omnory/crypto';

export type StoreName =
  'system' | 'meta' | 'blocks' | 'placements' | 'connectors' | 'revisions' | 'assets' | 'assetData';
export const STORE_NAMES: StoreName[] = [
  'system',
  'meta',
  'blocks',
  'placements',
  'connectors',
  'revisions',
  'assets',
  'assetData',
];
export interface RawRow {
  store: StoreName;
  key: string;
  value: unknown;
}
export interface WireRow {
  store: StoreName;
  key: string;
  value: unknown;
  blob?: string;
}
export interface ReadQuery {
  store: StoreName;
  key?: string;
  index?: 'lookup' | 'blockId';
  value?: string;
}
export interface RecordSnapshot {
  revision: number;
  rows: RawRow[];
}
export type RecordMutation =
  | { op: 'put' | 'add'; row: RawRow }
  | { op: 'delete'; store: StoreName; key: string }
  | { op: 'clear'; store: StoreName };
export interface RecordDriver {
  read(queries: ReadQuery[]): Promise<RecordSnapshot>;
  commit(operations: RecordMutation[], expectedRevision?: number): Promise<void>;
}

export async function toWire(row: RawRow): Promise<WireRow> {
  if (row.store === 'assetData') {
    const value = row.value as { id: string; data: Blob | Uint8Array; sealed?: boolean };
    const bytes =
      value.data instanceof Blob ? new Uint8Array(await value.data.arrayBuffer()) : value.data;
    return {
      store: row.store,
      key: row.key,
      value: { id: value.id, sealed: value.sealed },
      blob: toBase64(bytes),
    };
  }
  const value = row.value as { s?: Uint8Array } | null;
  return {
    ...row,
    value: value?.s instanceof Uint8Array ? { ...value, s: toBase64(value.s) } : value,
  };
}

export function fromWire(row: WireRow): RawRow {
  if (row.store === 'assetData')
    return { ...row, value: { ...(row.value as object), data: fromBase64(row.blob ?? '') } };
  const value = row.value as { s?: unknown } | null;
  return {
    store: row.store,
    key: row.key,
    value: typeof value?.s === 'string' ? { ...value, s: fromBase64(value.s) } : row.value,
  };
}
