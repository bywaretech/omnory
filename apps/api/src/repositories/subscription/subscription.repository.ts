import type { SubscriptionRow, SubscriptionStatus } from '../../domain/plans.ts';
import type { Queryable } from '../../infra/database/database.ts';

interface SubscriptionRecord extends SubscriptionRow {
  account_id: string;
  provider: string;
  customer_id: string;
  subscription_id: string | null;
  updated_at: number;
  provider_event_at: number | null;
}

interface SubscriptionUpsert {
  accountId: string;
  provider: string;
  customerId: string;
  subscriptionId: string;
  planId: string;
  status: SubscriptionStatus;
  currentPeriodEnd: number | null;
  pastDueSince: number | null;
  providerEventAt: number;
  now: number;
}

export class SubscriptionRepository {
  constructor(private readonly q: Queryable) {}

  findByAccount(accountId: string): Promise<SubscriptionRecord | null> {
    return this.q.one('SELECT * FROM subscriptions WHERE account_id = $1', [accountId]);
  }

  findByCustomer(provider: string, customerId: string): Promise<SubscriptionRecord | null> {
    return this.q.one('SELECT * FROM subscriptions WHERE provider = $1 AND customer_id = $2', [
      provider,
      customerId,
    ]);
  }

  findByEmail(email: string): Promise<SubscriptionRecord | null> {
    return this.q.one(
      'SELECT s.* FROM subscriptions s JOIN accounts a ON a.id = s.account_id WHERE a.email = $1',
      [email],
    );
  }

  async linkCustomer(
    accountId: string,
    provider: string,
    customerId: string,
    planId: string,
    now: number,
  ) {
    await this.q.query(
      `INSERT INTO subscriptions (account_id, provider, customer_id, plan_id, status, updated_at)
       VALUES ($1, $2, $3, $4, 'incomplete', $5)
       ON CONFLICT (account_id) DO UPDATE SET provider = $2, customer_id = $3, updated_at = $5`,
      [accountId, provider, customerId, planId, now],
    );
  }

  async upsert(s: SubscriptionUpsert): Promise<void> {
    await this.q.query(
      `INSERT INTO subscriptions (account_id, provider, customer_id, subscription_id, plan_id, status, current_period_end, past_due_since, updated_at, provider_event_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (account_id) DO UPDATE SET provider = $2, customer_id = $3, subscription_id = $4, plan_id = $5,
         status = $6, current_period_end = $7, past_due_since = $8, updated_at = $9, provider_event_at = $10`,
      [
        s.accountId,
        s.provider,
        s.customerId,
        s.subscriptionId,
        s.planId,
        s.status,
        s.currentPeriodEnd,
        s.pastDueSince,
        s.now,
        s.providerEventAt,
      ],
    );
  }

  async countPaying(): Promise<number> {
    return (
      (
        await this.q.one<{ n: number }>(
          "SELECT count(*) AS n FROM subscriptions WHERE status IN ('active', 'trialing')",
        )
      )?.n ?? 0
    );
  }
}
