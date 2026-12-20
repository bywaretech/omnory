import type { Queryable } from '../../infra/database/database.ts';

interface MfaState {
  totp_secret: string | null;
  totp_pending: string | null;
  totp_enabled_at: number | null;
  totp_last_step: number | null;
}

export class MfaRepository {
  constructor(private readonly q: Queryable) {}

  stateForUpdate(accountId: string): Promise<MfaState | null> {
    return this.q.one(
      'SELECT totp_secret, totp_pending, totp_enabled_at, totp_last_step FROM accounts WHERE id = $1 FOR UPDATE',
      [accountId],
    );
  }

  state(accountId: string): Promise<MfaState | null> {
    return this.q.one(
      'SELECT totp_secret, totp_pending, totp_enabled_at, totp_last_step FROM accounts WHERE id = $1',
      [accountId],
    );
  }

  async setPending(accountId: string, sealed: string): Promise<void> {
    await this.q.query('UPDATE accounts SET totp_pending = $2 WHERE id = $1', [accountId, sealed]);
  }

  async enable(accountId: string, sealed: string, step: number, now: number): Promise<void> {
    await this.q.query(
      'UPDATE accounts SET totp_secret = $2, totp_pending = NULL, totp_enabled_at = $4, totp_last_step = $3 WHERE id = $1',
      [accountId, sealed, step, now],
    );
  }

  async reseal(accountId: string, sealed: string): Promise<void> {
    await this.q.query('UPDATE accounts SET totp_secret = $2 WHERE id = $1', [accountId, sealed]);
  }

  async recordStep(accountId: string, step: number): Promise<void> {
    await this.q.query('UPDATE accounts SET totp_last_step = $2 WHERE id = $1', [accountId, step]);
  }

  async disable(accountId: string): Promise<void> {
    await this.q.query(
      'UPDATE accounts SET totp_secret = NULL, totp_pending = NULL, totp_enabled_at = NULL, totp_last_step = NULL WHERE id = $1',
      [accountId],
    );
  }
}
