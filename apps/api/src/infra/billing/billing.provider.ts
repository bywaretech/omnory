import type { SubscriptionStatus } from '../../domain/plans.ts';

export interface CheckoutInput {
  accountId: string;
  email: string;
  customerId: string | null;
  priceId: string;
  planId: string;
  successUrl: string;
  cancelUrl: string;
}

export type BillingEvent =
  | {
      id: string;
      type: 'customer.linked';
      accountId: string;
      customerId: string;
    }
  | {
      id: string;
      type: 'subscription.changed';
      accountId: string | null;
      customerId: string;
      subscriptionId: string;
      status: SubscriptionStatus;
      priceId: string | null;
      currentPeriodEnd: number | null;
      occurredAt: number;
    }
  | { id: string; type: 'ignored' };

export interface BillingProvider {
  readonly id: string;
  createCheckout(input: CheckoutInput): Promise<{ url: string }>;
  createPortal(customerId: string, returnUrl: string): Promise<{ url: string }>;
  cancelSubscription(subscriptionId: string): Promise<void>;
  parseWebhook(
    raw: Buffer,
    headers: Record<string, string | string[] | undefined>,
  ): BillingEvent | null;
}

const STATUSES: ReadonlySet<string> = new Set([
  'active',
  'trialing',
  'past_due',
  'unpaid',
  'canceled',
  'incomplete',
  'incomplete_expired',
]);

export function toStatus(value: unknown): SubscriptionStatus {
  return typeof value === 'string' && STATUSES.has(value)
    ? (value as SubscriptionStatus)
    : 'incomplete';
}
