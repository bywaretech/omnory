import { openDB } from 'idb';
export interface CopyFileHandle {
  name: string;
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  createWritable(): Promise<{
    write(data: Blob): Promise<void>;
    close(): Promise<void>;
    abort(): Promise<void>;
  }>;
}
export async function savedCopyTarget(
  handle?: CopyFileHandle | null,
  workspaceId = 'default',
): Promise<CopyFileHandle | null> {
  const db = await openDB('omnory-copy-target', 1, {
    upgrade(db) {
      db.createObjectStore('target');
    },
  });
  const key = workspaceId === 'default' ? 'file' : `file:${workspaceId}`;
  try {
    if (handle !== undefined) {
      if (handle) await db.put('target', handle, key);
      else await db.delete('target', key);
    }
    return (await db.get('target', key)) ?? null;
  } finally {
    db.close();
  }
}
