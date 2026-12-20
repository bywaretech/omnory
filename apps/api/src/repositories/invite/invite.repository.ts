import type { Queryable } from '../../infra/database/database.ts';

export class InviteRepository {
  constructor(private readonly q: Queryable) {}

  async create(id: string, vaultId: string, secretHash: string, expiresAt: number): Promise<void> {
    await this.q.query(
      'INSERT INTO invites (id, vault_id, secret_hash, expires_at) VALUES ($1, $2, $3, $4)',
      [id, vaultId, secretHash, expiresAt],
    );
  }

  consume(
    id: string,
    vaultId: string,
  ): Promise<{ secret_hash: string; expires_at: number } | null> {
    return this.q.one(
      'DELETE FROM invites WHERE id = $1 AND vault_id = $2 RETURNING secret_hash, expires_at',
      [id, vaultId],
    );
  }

  async purgeExpired(now: number, vaultId?: string): Promise<number> {
    const rows = vaultId
      ? await this.q.query(
          'DELETE FROM invites WHERE vault_id = $1 AND expires_at < $2 RETURNING id',
          [vaultId, now],
        )
      : await this.q.query('DELETE FROM invites WHERE expires_at < $1 RETURNING id', [now]);
    return rows.length;
  }
}
