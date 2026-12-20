import type { Queryable } from '../../infra/database/database.ts';

export const objectKey = (vaultId: string, key: string) => `${vaultId}/${key}`;

export class BlobRepository {
  constructor(private readonly q: Queryable) {}

  find(vaultId: string, key: string): Promise<{ size: number; pending: boolean } | null> {
    return this.q.one('SELECT size, pending FROM blobs WHERE vault_id = $1 AND key = $2', [
      vaultId,
      key,
    ]);
  }

  async reserve(vaultId: string, key: string, size: number, now: number): Promise<void> {
    await this.q.query(
      'INSERT INTO blobs (vault_id, key, size, created_at, orphaned_at, pending) VALUES ($1, $2, $3, $4, $4, true)',
      [vaultId, key, size, now],
    );
  }

  async markStored(vaultId: string, key: string, now: number): Promise<boolean> {
    const rows = await this.q.query(
      'UPDATE blobs SET orphaned_at = NULL, pending = false, created_at = $3 WHERE vault_id = $1 AND key = $2 AND pending RETURNING key',
      [vaultId, key, now],
    );
    return rows.length > 0;
  }

  async touchPending(vaultId: string, key: string, size: number, now: number): Promise<void> {
    await this.q.query(
      'UPDATE blobs SET size = $3, created_at = $4, orphaned_at = $4 WHERE vault_id = $1 AND key = $2 AND pending',
      [vaultId, key, size, now],
    );
  }

  async unorphan(vaultId: string, keys: readonly string[]): Promise<number> {
    const rows = await this.q.query(
      'UPDATE blobs SET orphaned_at = NULL WHERE vault_id = $1 AND key = ANY($2::text[]) AND orphaned_at IS NOT NULL AND NOT pending RETURNING key',
      [vaultId, keys],
    );
    return rows.length;
  }

  async orphanAllExcept(
    vaultId: string,
    keys: readonly string[],
    now: number,
    createdBefore: number,
  ): Promise<number> {
    const rows = await this.q.query(
      `UPDATE blobs SET orphaned_at = $3
         WHERE vault_id = $1 AND NOT (key = ANY($2::text[])) AND orphaned_at IS NULL AND NOT pending AND created_at < $4
         RETURNING key`,
      [vaultId, keys, now, createdBefore],
    );
    return rows.length;
  }

  remove(vaultId: string, key: string, onlyStored = true): Promise<{ size: number } | null> {
    return this.q.one(
      `DELETE FROM blobs WHERE vault_id = $1 AND key = $2 ${onlyStored ? 'AND NOT pending' : ''} RETURNING size`,
      [vaultId, key],
    );
  }

  removeExpired(
    vaultId: string,
    key: string,
    now: number,
    dayMs: number,
    pendingBefore: number,
  ): Promise<{ size: number } | null> {
    return this.q.one(
      `DELETE FROM blobs b USING vaults v
        WHERE v.id = b.vault_id AND b.vault_id = $4 AND b.key = $5
          AND ((b.pending AND b.created_at < $3)
            OR (NOT b.pending AND b.orphaned_at IS NOT NULL
                AND b.orphaned_at < $1::bigint - (coalesce((v.limits->>'retentionDays')::bigint, 7) * $2::bigint)))
        RETURNING b.size`,
      [now, dayMs, pendingBefore, vaultId, key],
    );
  }

  expired(now: number, dayMs: number, pendingBefore: number, limit: number) {
    return this.q.query<{ vault_id: string; key: string; size: number }>(
      `SELECT b.vault_id, b.key, b.size FROM blobs b JOIN vaults v ON v.id = b.vault_id
        WHERE (b.pending AND b.created_at < $3)
           OR (NOT b.pending AND b.orphaned_at IS NOT NULL
               AND b.orphaned_at < $1::bigint - (coalesce((v.limits->>'retentionDays')::bigint, 7) * $2::bigint))
        LIMIT $4`,
      [now, dayMs, pendingBefore, limit],
    );
  }

  async queueDeletion(key: string, now: number): Promise<void> {
    await this.q.query(
      'INSERT INTO object_deletions (object_key, queued_at) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [key, now],
    );
  }

  async queueVaults(vaultIds: readonly string[], now: number): Promise<void> {
    await this.q.query(
      `INSERT INTO object_deletions (object_key, queued_at)
       SELECT vault_id || '/' || key, $2 FROM blobs WHERE vault_id = ANY($1::uuid[])
       ON CONFLICT DO NOTHING`,
      [vaultIds, now],
    );
  }

  async unqueueDeletion(key: string): Promise<void> {
    await this.q.query('DELETE FROM object_deletions WHERE object_key = $1', [key]);
  }

  pendingDeletions(limit: number): Promise<{ object_key: string }[]> {
    return this.q.query('SELECT object_key FROM object_deletions ORDER BY queued_at LIMIT $1', [
      limit,
    ]);
  }

  async completeDeletion(key: string): Promise<void> {
    await this.q.query('DELETE FROM object_deletions WHERE object_key = $1', [key]);
  }
}
