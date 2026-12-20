import type { Queryable } from '../../infra/database/database.ts';

interface OpRow {
  seq: number;
  key: string;
  ct: string;
}

export class OpRepository {
  constructor(private readonly q: Queryable) {}

  async sizes(vaultId: string, keys: readonly string[]): Promise<Map<string, number>> {
    const rows = await this.q.query<{ key: string; size: number }>(
      'SELECT key, size FROM ops WHERE vault_id = $1 AND key = ANY($2::text[])',
      [vaultId, keys],
    );
    return new Map(rows.map((r) => [r.key, r.size]));
  }

  async foreignSeqs(
    vaultId: string,
    keys: readonly string[],
    deviceId: string,
  ): Promise<Map<string, number>> {
    const rows = await this.q.query<{ key: string; seq: number }>(
      `SELECT key, seq FROM ops
        WHERE vault_id = $1 AND key = ANY($2::text[]) AND device_id IS DISTINCT FROM $3`,
      [vaultId, keys, deviceId],
    );
    return new Map(rows.map((r) => [r.key, Number(r.seq)]));
  }

  async replace(vaultId: string, key: string, ct: string, deviceId: string): Promise<void> {
    await this.q.query('DELETE FROM ops WHERE vault_id = $1 AND key = $2', [vaultId, key]);
    await this.q.query(
      'INSERT INTO ops (vault_id, key, ct, size, device_id) VALUES ($1, $2, $3, $4, $5)',
      [vaultId, key, ct, ct.length, deviceId],
    );
  }

  async cursor(vaultId: string): Promise<number> {
    return (
      (
        await this.q.one<{ seq: number }>(
          'SELECT coalesce(max(seq), 0) AS seq FROM ops WHERE vault_id = $1',
          [vaultId],
        )
      )?.seq ?? 0
    );
  }

  page(vaultId: string, since: number, limit: number, maxBytes: number): Promise<OpRow[]> {
    return this.q.query(
      `WITH page AS (
         SELECT seq, size FROM ops WHERE vault_id = $1 AND seq > $2 ORDER BY seq LIMIT $3
       ), sized AS (
         SELECT seq, sum(size) OVER (ORDER BY seq) - size AS before FROM page
       )
       SELECT o.seq, o.key, o.ct FROM ops o JOIN sized s ON s.seq = o.seq
        WHERE s.before < $4 ORDER BY o.seq`,
      [vaultId, since, limit, maxBytes],
    );
  }
}
