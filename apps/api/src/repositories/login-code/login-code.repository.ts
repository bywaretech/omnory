import type { Queryable } from '../../infra/database/database.ts';

interface LoginCodeRow {
  id: string;
  code_hash: string;
  attempts: number;
  expires_at: number;
}

export class LoginCodeRepository {
  constructor(private readonly q: Queryable) {}

  async replace(
    id: string,
    email: string,
    codeHash: string,
    now: number,
    expiresAt: number,
  ): Promise<void> {
    await this.q.query('DELETE FROM login_codes WHERE email = $1', [email]);
    await this.q.query(
      'INSERT INTO login_codes (id, email, code_hash, created_at, expires_at) VALUES ($1, $2, $3, $4, $5)',
      [id, email, codeHash, now, expiresAt],
    );
  }

  latestForUpdate(email: string): Promise<LoginCodeRow | null> {
    return this.q.one(
      'SELECT id, code_hash, attempts, expires_at FROM login_codes WHERE email = $1 ORDER BY created_at DESC LIMIT 1 FOR UPDATE',
      [email],
    );
  }

  async recordAttempt(id: string): Promise<void> {
    await this.q.query('UPDATE login_codes SET attempts = attempts + 1 WHERE id = $1', [id]);
  }

  async deleteForEmail(email: string): Promise<void> {
    await this.q.query('DELETE FROM login_codes WHERE email = $1', [email]);
  }

  async purgeExpired(now: number): Promise<number> {
    return (await this.q.query('DELETE FROM login_codes WHERE expires_at < $1 RETURNING id', [now]))
      .length;
  }
}
