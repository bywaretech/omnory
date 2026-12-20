import { randomUUID } from 'node:crypto';
import { AppError, badGateway, badRequest, conflict, notFound } from '../../core/errors.ts';
import type { Metrics } from '../../core/metrics.ts';
import { FREE_PLAN, type SubscriptionStatus } from '../../domain/plans.ts';
import type { AccountSession } from '../../domain/types.ts';
import { FakeBilling } from '../../infra/billing/fake/fake.provider.ts';
import type { BillingEvent, BillingProvider } from '../../infra/billing/billing.provider.ts';
import type { UnitOfWork } from '../../repositories/index.ts';
import type { PlanService } from '../plan/plan.service.ts';
import type { RateLimitService } from '../rate-limit/rate-limit.service.ts';

const OPEN_STATUSES = new Set(['active', 'trialing', 'past_due']);

export class BillingService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly plans: PlanService,
    private readonly provider: BillingProvider | null,
    private readonly rateLimits: RateLimitService,
    private readonly metrics: Metrics,
    private readonly publicUrl: string,
    private readonly clock: () => number,
    private readonly trustedOrigins: readonly string[] = [],
  ) {}

  private requireProvider(): BillingProvider {
    if (!this.provider || !this.plans.catalog.enabled) throw notFound('billing_disabled');
    return this.provider;
  }

  resolveReturnUrl(value: unknown, fallback: string): string {
    if (typeof value !== 'string') return `${this.publicUrl}${fallback}`;
    try {
      const url = new URL(value, this.publicUrl);
      const trusted = [new URL(this.publicUrl).origin, ...this.trustedOrigins];
      if (!trusted.includes(url.origin)) throw new Error('origin');
      return url.toString();
    } catch {
      throw badRequest('invalid_return_url');
    }
  }

  async checkout(
    session: AccountSession,
    planId: string,
    successUrl: string,
    cancelUrl: string,
    now: number,
  ) {
    const provider = this.requireProvider();
    const plan = this.plans.catalog.get(planId);
    const priceId = plan?.prices[provider.id];
    if (!plan || !priceId) throw badRequest('plan_not_purchasable');
    const current = await this.uow.repos.subscriptions.findByAccount(session.accountId);
    if (current && current.plan_id === plan.id && OPEN_STATUSES.has(current.status))
      throw conflict('already_subscribed');
    await this.rateLimits.consume(`checkout:${session.accountId}`, 10, 60 * 60_000, now);
    try {
      return await provider.createCheckout({
        accountId: session.accountId,
        email: session.email,
        customerId: current?.provider === provider.id ? current.customer_id : null,
        priceId,
        planId: plan.id,
        successUrl,
        cancelUrl,
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw badGateway('billing_unavailable');
    }
  }

  async portal(session: AccountSession, returnUrl: string) {
    const provider = this.provider;
    const current = await this.uow.repos.subscriptions.findByAccount(session.accountId);
    if (!provider || !current || current.provider !== provider.id)
      throw notFound('no_subscription');
    try {
      return await provider.createPortal(current.customer_id, returnUrl);
    } catch {
      throw badGateway('billing_unavailable');
    }
  }

  async webhook(
    providerId: string,
    raw: Buffer,
    headers: Record<string, string | string[] | undefined>,
  ) {
    const provider = this.provider;
    if (!provider || provider.id !== providerId) throw notFound();
    const event = provider.parseWebhook(raw, headers);
    if (!event) throw badRequest('invalid_signature');
    const applied = await this.apply(provider.id, event);
    this.metrics.inc('billing_events_total', { provider: provider.id, applied: String(applied) });
  }

  async apply(provider: string, event: BillingEvent): Promise<boolean> {
    const now = this.clock();
    return this.uow.transaction(async (r) => {
      if (
        !(await r.billingEvents.record(provider, event.id, event.type, now)) ||
        event.type === 'ignored'
      )
        return false;
      if (event.type === 'customer.linked') {
        if (!(await r.accounts.findById(event.accountId))) return false;
        await r.subscriptions.linkCustomer(
          event.accountId,
          provider,
          event.customerId,
          FREE_PLAN,
          now,
        );
        await r.billingEvents.attach(provider, event.id, event.accountId);
        return true;
      }
      const linked = await r.subscriptions.findByCustomer(provider, event.customerId);
      const accountId = linked?.account_id ?? event.accountId;
      if (!accountId || !(await r.accounts.findById(accountId))) return false;
      const previous = await r.subscriptions.findByAccount(accountId);
      if (
        previous?.provider_event_at != null &&
        previous.subscription_id === event.subscriptionId &&
        event.occurredAt < previous.provider_event_at
      )
        return false;
      const plan = event.priceId ? this.plans.catalog.byPrice(provider, event.priceId) : undefined;
      await r.subscriptions.upsert({
        accountId,
        provider,
        customerId: event.customerId,
        subscriptionId: event.subscriptionId,
        planId: plan?.id ?? previous?.plan_id ?? FREE_PLAN,
        status: event.status,
        currentPeriodEnd: event.currentPeriodEnd,
        pastDueSince:
          event.status === 'past_due'
            ? previous?.status === 'past_due'
              ? previous.past_due_since
              : now
            : null,
        providerEventAt: event.occurredAt,
        now,
      });
      await r.billingEvents.attach(provider, event.id, accountId);
      return true;
    });
  }

  async completeFakeCheckout(token: string, now: number): Promise<string> {
    const provider = this.provider;
    if (!(provider instanceof FakeBilling)) throw notFound();
    const checkout = provider.checkouts.get(token);
    if (!checkout) throw notFound();
    provider.checkouts.delete(token);
    const { accountId, priceId, successUrl } = checkout.input;
    await this.apply(provider.id, {
      id: `evt_${randomUUID()}`,
      type: 'customer.linked',
      accountId,
      customerId: checkout.customerId,
    });
    await this.apply(provider.id, {
      id: `evt_${randomUUID()}`,
      type: 'subscription.changed',
      accountId,
      customerId: checkout.customerId,
      subscriptionId: `fake_sub_${accountId}`,
      status: 'active',
      priceId,
      currentPeriodEnd: now + 30 * 24 * 60 * 60_000,
      occurredAt: now,
    });
    return successUrl;
  }

  async setFakeStatus(email: string, status: SubscriptionStatus): Promise<void> {
    const provider = this.provider;
    if (!(provider instanceof FakeBilling)) throw notFound();
    const row = await this.uow.repos.subscriptions.findByEmail(email);
    if (!row || !row.subscription_id) throw notFound();
    await this.apply(provider.id, {
      id: `evt_${randomUUID()}`,
      type: 'subscription.changed',
      accountId: row.account_id,
      customerId: row.customer_id,
      subscriptionId: row.subscription_id,
      status,
      priceId: this.plans.catalog.get(row.plan_id)?.prices[provider.id] ?? null,
      currentPeriodEnd: row.current_period_end,
      occurredAt: Math.max(this.clock(), (row.provider_event_at ?? 0) + 1),
    });
  }
}
