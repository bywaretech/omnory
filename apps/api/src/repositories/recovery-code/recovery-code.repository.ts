import type { Queryable } from '../../infra/database/database.ts';

export class RecoveryCodeRepository {
  constructor(private readonly q: Queryable) {}

  async replace(accountId: string, hashes: readonly string[]): Promise<void> {
    await this.q.query('DELETE FROM recovery_codes WHERE account_id = $1', [accountId]);
    await this.q.query(
      'INSERT INTO recovery_codes (account_id, code_hash) SELECT $1, unnest($2::text[])',
      [accountId, hashes],
    );
  }

  async use(accountId: string, hash: string, now: number): Promise<boolean> {
    const rows = await this.q.query(
      'UPDATE recovery_codes SET used_at = $3 WHERE account_id = $1 AND code_hash = $2 AND used_at IS NULL RETURNING code_hash',
      [accountId, hash, now],
    );
    return rows.length > 0;
  }

  async remaining(accountId: string): Promise<number> {
    return (
      (
        await this.q.one<{ n: number }>(
          'SELECT count(*) AS n FROM recovery_codes WHERE account_id = $1 AND used_at IS NULL',
          [accountId],
        )
      )?.n ?? 0
    );
  }

  async clear(accountId: string): Promise<void> {
    await this.q.query('DELETE FROM recovery_codes WHERE account_id = $1', [accountId]);
  }
}
