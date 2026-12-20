import type { Queryable } from '../../infra/database/database.ts';

export class BillingEventRepository {
  constructor(private readonly q: Queryable) {}

  async record(provider: string, eventId: string, type: string, now: number): Promise<boolean> {
    const rows = await this.q.query(
      'INSERT INTO billing_events (provider, event_id, type, received_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING event_id',
      [provider, eventId.slice(0, 255), type, now],
    );
    return rows.length > 0;
  }

  async attach(provider: string, eventId: string, accountId: string): Promise<void> {
    await this.q.query(
      'UPDATE billing_events SET account_id = $3 WHERE provider = $1 AND event_id = $2',
      [provider, eventId.slice(0, 255), accountId],
    );
  }

  listForAccount(accountId: string) {
    return this.q.query<{ provider: string; type: string; receivedAt: number }>(
      'SELECT provider, type, received_at AS "receivedAt" FROM billing_events WHERE account_id = $1 ORDER BY received_at',
      [accountId],
    );
  }
}
