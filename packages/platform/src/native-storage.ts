import { invoke } from '@tauri-apps/api/core';
import { DomainError } from '@omnory/domain';
import {
  fromWire,
  toWire,
  type ReadQuery,
  type RecordDriver,
  type RecordMutation,
  type WireRow,
} from '@omnory/storage';

export function createNativeRecordDriver(namespace = 'default'): RecordDriver {
  const call = async <T>(command: string, args: Record<string, unknown>): Promise<T> => {
    try {
      return await invoke<T>(command, { ...args, namespace });
    } catch (error) {
      throw new DomainError('storage.unavailable', undefined, { cause: error });
    }
  };
  return {
    async read(queries: ReadQuery[]) {
      const snapshot = await call<{ revision: number; rows: WireRow[] }>('storage_read', {
        queries,
      });
      return { revision: snapshot.revision, rows: snapshot.rows.map(fromWire) };
    },
    async commit(operations: RecordMutation[], expectedRevision?: number) {
      const encoded = await Promise.all(
        operations.map(async (op) => ('row' in op ? { ...op, row: await toWire(op.row) } : op)),
      );
      await call('storage_commit', {
        operations: encoded,
        expectedRevision: expectedRevision ?? null,
      });
    },
  };
}
