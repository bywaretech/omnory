import type { Limits } from '../../domain/plans.ts';
import type { Queryable } from '../../infra/database/database.ts';

interface VaultUsageRow {
  id: string;
  op_bytes: number;
  blob_bytes: number;
  devices: number;
  created_at: number;
}

export class VaultRepository {
  constructor(private readonly q: Queryable) {}

  async create(id: string, limits: Limits, now: number): Promise<void> {
    await this.q.query('INSERT INTO vaults (id, created_at, limits) VALUES ($1, $2, $3)', [
      id,
      now,
      limits,
    ]);
  }

  lockUsage(id: string): Promise<{ op_bytes: number; blob_bytes: number } | null> {
    return this.q.one('SELECT op_bytes, blob_bytes FROM vaults WHERE id = $1 FOR UPDATE', [id]);
  }

  async updateLimits(id: string, limits: Limits): Promise<void> {
    await this.q.query('UPDATE vaults SET limits = $2 WHERE id = $1 AND limits <> $2::jsonb', [
      id,
      limits,
    ]);
  }

  async addOpBytes(id: string, delta: number): Promise<void> {
    await this.q.query('UPDATE vaults SET op_bytes = greatest(0, op_bytes + $2) WHERE id = $1', [
      id,
      delta,
    ]);
  }

  async addBlobBytes(id: string, delta: number): Promise<void> {
    await this.q.query(
      'UPDATE vaults SET blob_bytes = greatest(0, blob_bytes + $2) WHERE id = $1',
      [id, delta],
    );
  }

  usage(ids: readonly string[], now = Date.now()): Promise<VaultUsageRow[]> {
    return this.q.query(
      `SELECT v.id, v.op_bytes, v.blob_bytes, v.created_at,
              (SELECT count(*) FROM devices d WHERE d.vault_id = v.id AND NOT d.revoked AND (d.share_id IS NULL OR EXISTS(SELECT 1 FROM workspace_shares s WHERE s.id=d.share_id AND NOT s.revoked AND s.expires_at>$2))) AS devices
         FROM vaults v WHERE v.id = ANY($1::uuid[]) ORDER BY v.created_at`,
      [ids, now],
    );
  }

  async deleteMany(ids: readonly string[]): Promise<void> {
    await this.q.query('DELETE FROM vaults WHERE id = ANY($1::uuid[])', [ids]);
  }

  totals(): Promise<{ vaults: number; stored_bytes: number } | null> {
    return this.q.one(
      'SELECT count(*) AS vaults, coalesce(sum(op_bytes + blob_bytes), 0) AS stored_bytes FROM vaults',
    );
  }
}
