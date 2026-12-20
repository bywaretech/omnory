import type { Queryable } from '../../infra/database/database.ts';

interface DeviceRow {
  id: string;
  name: string;
  created_at: number;
  last_seen: number;
  revoked: boolean;
}

export class DeviceRepository {
  constructor(private readonly q: Queryable) {}

  async create(
    id: string,
    vaultId: string,
    tokenHash: string,
    name: string,
    now: number,
  ): Promise<void> {
    await this.q.query(
      'INSERT INTO devices (id, vault_id, token_hash, name, created_at, last_seen) VALUES ($1, $2, $3, $4, $5, $5)',
      [id, vaultId, tokenHash, name, now],
    );
  }

  credentials(
    vaultId: string,
    id: string,
  ): Promise<{ token_hash: string; revoked: boolean } | null> {
    return this.q.one('SELECT token_hash, revoked FROM devices WHERE id = $1 AND vault_id = $2', [
      id,
      vaultId,
    ]);
  }

  async touch(id: string, now: number): Promise<void> {
    await this.q.query(
      'UPDATE devices SET last_seen = $2 WHERE id = $1 AND last_seen < $2::bigint - 30000',
      [id, now],
    );
  }

  list(vaultId: string): Promise<DeviceRow[]> {
    return this.q.query(
      'SELECT id, name, created_at, last_seen, revoked FROM devices WHERE vault_id = $1 ORDER BY created_at',
      [vaultId],
    );
  }

  listForVaults(vaultIds: readonly string[]) {
    return this.q.query<{
      vaultId: string;
      name: string;
      createdAt: number;
      lastSeen: number;
      revoked: boolean;
    }>(
      'SELECT vault_id AS "vaultId", name, created_at AS "createdAt", last_seen AS "lastSeen", revoked FROM devices WHERE vault_id = ANY($1::uuid[]) ORDER BY created_at',
      [vaultIds],
    );
  }

  async revoke(vaultId: string, id: string): Promise<boolean> {
    const rows = await this.q.query(
      'UPDATE devices SET revoked = true WHERE id = $1 AND vault_id = $2 RETURNING id',
      [id, vaultId],
    );
    return rows.length > 0;
  }

  async revokeLeastRecentOfAccount(
    vaultId: string,
    accountId: string,
    now: number,
  ): Promise<boolean> {
    const rows = await this.q.query(
      `UPDATE devices SET revoked = true WHERE id = (
         SELECT d.id FROM devices d JOIN workspace_shares s ON s.id = d.share_id
          WHERE d.vault_id = $1 AND d.account_id = $2 AND NOT d.revoked
            AND NOT s.revoked AND s.expires_at > $3
          ORDER BY d.last_seen, d.created_at LIMIT 1
       ) RETURNING id`,
      [vaultId, accountId, now],
    );
    return rows.length > 0;
  }

  activeSeats(vaultId: string, now: number) {
    return this.q.query<{ shareId: string | null; accountId: string | null; deviceId: string }>(
      `SELECT d.share_id AS "shareId", d.account_id AS "accountId", d.id AS "deviceId"
         FROM devices d WHERE d.vault_id = $1 AND NOT d.revoked AND (d.share_id IS NULL OR EXISTS (
           SELECT 1 FROM workspace_shares s
            WHERE s.id = d.share_id AND NOT s.revoked AND s.expires_at > $2))`,
      [vaultId, now],
    );
  }

  async countActive(vaultId: string, now = Date.now()): Promise<number> {
    return (
      (
        await this.q.one<{ n: number }>(
          'SELECT count(*) AS n FROM devices d WHERE vault_id=$1 AND NOT d.revoked AND (d.share_id IS NULL OR EXISTS (SELECT 1 FROM workspace_shares s WHERE s.id=d.share_id AND NOT s.revoked AND s.expires_at>$2))',
          [vaultId, now],
        )
      )?.n ?? 0
    );
  }

  async countAllActive(): Promise<number> {
    return (
      (await this.q.one<{ n: number }>('SELECT count(*) AS n FROM devices WHERE NOT revoked'))?.n ??
      0
    );
  }
}
