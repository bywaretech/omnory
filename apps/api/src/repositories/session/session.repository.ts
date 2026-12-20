import type { Queryable } from '../../infra/database/database.ts';

interface SessionLookup {
  account_id: string;
  token_hash: string;
  expires_at: number;
  last_used_at: number;
  email: string;
}

export class SessionRepository {
  constructor(private readonly q: Queryable) {}

  async create(input: {
    id: string;
    accountId: string;
    tokenHash: string;
    label: string;
    now: number;
    expiresAt: number;
  }): Promise<void> {
    await this.q.query(
      'INSERT INTO sessions (id, account_id, token_hash, label, created_at, last_used_at, expires_at) VALUES ($1, $2, $3, $4, $5, $5, $6)',
      [input.id, input.accountId, input.tokenHash, input.label, input.now, input.expiresAt],
    );
  }

  find(id: string): Promise<SessionLookup | null> {
    return this.q.one(
      `SELECT s.account_id, s.token_hash, s.expires_at, s.last_used_at, a.email
         FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.id = $1`,
      [id],
    );
  }

  async touch(id: string, now: number, expiresAt: number): Promise<void> {
    await this.q.query('UPDATE sessions SET last_used_at = $2, expires_at = $3 WHERE id = $1', [
      id,
      now,
      expiresAt,
    ]);
  }

  async delete(id: string): Promise<void> {
    await this.q.query('DELETE FROM sessions WHERE id = $1', [id]);
  }

  listForAccount(accountId: string) {
    return this.q.query<{
      label: string;
      createdAt: number;
      lastUsedAt: number;
      expiresAt: number;
    }>(
      'SELECT label, created_at AS "createdAt", last_used_at AS "lastUsedAt", expires_at AS "expiresAt" FROM sessions WHERE account_id = $1 ORDER BY created_at',
      [accountId],
    );
  }

  listActive(accountId: string, now: number) {
    return this.q.query<{ id: string; label: string; createdAt: number; lastUsedAt: number }>(
      'SELECT id, label, created_at AS "createdAt", last_used_at AS "lastUsedAt" FROM sessions WHERE account_id = $1 AND expires_at > $2 ORDER BY last_used_at DESC',
      [accountId, now],
    );
  }

  async deleteOthers(accountId: string, keepId: string): Promise<number> {
    const rows = await this.q.query(
      'DELETE FROM sessions WHERE account_id = $1 AND id <> $2 RETURNING id',
      [accountId, keepId],
    );
    return rows.length;
  }

  async purgeExpired(now: number): Promise<number> {
    return (await this.q.query('DELETE FROM sessions WHERE expires_at < $1 RETURNING id', [now]))
      .length;
  }
}
