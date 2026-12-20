import type { Queryable } from '../../infra/database/database.ts';

export interface PasskeyRow {
  id: string;
  account_id: string;
  public_key: Buffer;
  counter: number;
  transports: string[];
  name: string;
  created_at: number;
  last_used_at: number | null;
}

export interface WebauthnChallengeRow {
  challenge: string;
  account_id: string | null;
}

const COLUMNS = 'id, account_id, public_key, counter, transports, name, created_at, last_used_at';

export class PasskeyRepository {
  constructor(private readonly q: Queryable) {}

  async create(row: Omit<PasskeyRow, 'last_used_at'>): Promise<void> {
    await this.q.query(
      'INSERT INTO passkeys (id, account_id, public_key, counter, transports, name, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [
        row.id,
        row.account_id,
        row.public_key,
        row.counter,
        row.transports,
        row.name,
        row.created_at,
      ],
    );
  }

  find(id: string): Promise<PasskeyRow | null> {
    return this.q.one(`SELECT ${COLUMNS} FROM passkeys WHERE id = $1`, [id]);
  }

  findForUpdate(id: string): Promise<PasskeyRow | null> {
    return this.q.one(`SELECT ${COLUMNS} FROM passkeys WHERE id = $1 FOR UPDATE`, [id]);
  }

  list(accountId: string): Promise<PasskeyRow[]> {
    return this.q.query(
      `SELECT ${COLUMNS} FROM passkeys WHERE account_id = $1 ORDER BY created_at`,
      [accountId],
    );
  }

  async count(accountId: string): Promise<number> {
    const row = await this.q.one<{ n: number }>(
      'SELECT count(*)::int AS n FROM passkeys WHERE account_id = $1',
      [accountId],
    );
    return row?.n ?? 0;
  }

  async recordUse(id: string, counter: number, now: number): Promise<void> {
    await this.q.query('UPDATE passkeys SET counter = $2, last_used_at = $3 WHERE id = $1', [
      id,
      counter,
      now,
    ]);
  }

  async rename(accountId: string, id: string, name: string): Promise<boolean> {
    const rows = await this.q.query(
      'UPDATE passkeys SET name = $3 WHERE id = $1 AND account_id = $2 RETURNING id',
      [id, accountId, name],
    );
    return rows.length > 0;
  }

  async delete(accountId: string, id: string): Promise<boolean> {
    const rows = await this.q.query(
      'DELETE FROM passkeys WHERE id = $1 AND account_id = $2 RETURNING id',
      [id, accountId],
    );
    return rows.length > 0;
  }

  async createChallenge(
    id: string,
    challenge: string,
    purpose: 'register' | 'login',
    accountId: string | null,
    expiresAt: number,
  ): Promise<void> {
    await this.q.query(
      'INSERT INTO webauthn_challenges (id, challenge, account_id, purpose, expires_at) VALUES ($1, $2, $3, $4, $5)',
      [id, challenge, accountId, purpose, expiresAt],
    );
  }

  takeChallenge(
    id: string,
    purpose: 'register' | 'login',
    now: number,
  ): Promise<WebauthnChallengeRow | null> {
    return this.q.one(
      'DELETE FROM webauthn_challenges WHERE id = $1 AND purpose = $2 AND expires_at > $3 RETURNING challenge, account_id',
      [id, purpose, now],
    );
  }

  async purgeExpired(now: number): Promise<number> {
    return (
      await this.q.query('DELETE FROM webauthn_challenges WHERE expires_at < $1 RETURNING id', [
        now,
      ])
    ).length;
  }
}
