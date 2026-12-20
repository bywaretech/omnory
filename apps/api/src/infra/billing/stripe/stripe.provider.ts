import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  type BillingEvent,
  type BillingProvider,
  type CheckoutInput,
  toStatus,
} from '../billing.provider.ts';

const API = 'https://api.stripe.com/v1';
const TOLERANCE_S = 300;

type Fetch = typeof fetch;

function form(values: Record<string, string | undefined>): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(values)) if (v !== undefined) params.append(k, v);
  return params.toString();
}

export function verifyStripeSignature(
  raw: Buffer,
  header: string | undefined,
  secret: string,
  nowSeconds: number,
): boolean {
  if (!header || header.length > 2048) return false;
  const parts = header.split(',').map((p) => p.split('=') as [string, string]);
  const timestamp = Number(parts.find(([k]) => k === 't')?.[1]);
  if (!Number.isFinite(timestamp) || Math.abs(nowSeconds - timestamp) > TOLERANCE_S) return false;
  const expected = createHmac('sha256', secret).update(`${timestamp}.`).update(raw).digest();
  return parts
    .filter(([k]) => k === 'v1')
    .some(([, v]) => {
      const given = Buffer.from(v ?? '', 'hex');
      return given.length === expected.length && timingSafeEqual(given, expected);
    });
}

export class StripeBilling implements BillingProvider {
  readonly id = 'stripe';

  constructor(
    private readonly secretKey: string,
    private readonly webhookSecret: string,
    private readonly fetcher: Fetch = (...a) => globalThis.fetch(...a),
    private readonly clock: () => number = Date.now,
  ) {
    if (!/^(sk|rk)_(test|live)_/.test(secretKey)) throw new Error('invalid Stripe secret key');
    if (!webhookSecret.startsWith('whsec_')) throw new Error('invalid Stripe webhook secret');
  }

  private async call(
    path: string,
    body: Record<string, string | undefined>,
    idempotencyKey?: string,
  ) {
    const response = await this.fetcher(`${API}${path}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.secretKey}`,
        'content-type': 'application/x-www-form-urlencoded',
        ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
      },
      body: form(body),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) throw new Error(`stripe ${response.status}`);
    return json;
  }

  async createCheckout(input: CheckoutInput) {
    const session = await this.call('/checkout/sessions', {
      mode: 'subscription',
      'line_items[0][price]': input.priceId,
      'line_items[0][quantity]': '1',
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      client_reference_id: input.accountId,
      customer: input.customerId ?? undefined,
      customer_email: input.customerId ? undefined : input.email,
      'metadata[account_id]': input.accountId,
      'subscription_data[metadata][account_id]': input.accountId,
      'subscription_data[metadata][plan_id]': input.planId,
      allow_promotion_codes: 'true',
    });
    const url = session['url'];
    if (typeof url !== 'string' || !url.startsWith('https://'))
      throw new Error('stripe checkout url');
    return { url };
  }

  async createPortal(customerId: string, returnUrl: string) {
    const session = await this.call('/billing_portal/sessions', {
      customer: customerId,
      return_url: returnUrl,
    });
    const url = session['url'];
    if (typeof url !== 'string' || !url.startsWith('https://'))
      throw new Error('stripe portal url');
    return { url };
  }

  async cancelSubscription(subscriptionId: string) {
    const response = await this.fetcher(
      `${API}/subscriptions/${encodeURIComponent(subscriptionId)}`,
      {
        method: 'DELETE',
        headers: { authorization: `Bearer ${this.secretKey}` },
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!response.ok && response.status !== 404) throw new Error(`stripe ${response.status}`);
  }

  parseWebhook(
    raw: Buffer,
    headers: Record<string, string | string[] | undefined>,
  ): BillingEvent | null {
    const header = headers['stripe-signature'];
    if (
      !verifyStripeSignature(
        raw,
        typeof header === 'string' ? header : undefined,
        this.webhookSecret,
        Math.floor(this.clock() / 1000),
      )
    )
      return null;
    const event = JSON.parse(raw.toString('utf8')) as {
      id: string;
      type: string;
      created?: number;
      data: { object: Record<string, unknown> };
    };
    if (typeof event.id !== 'string') return null;
    const object = event.data?.object ?? {};
    const meta = (object['metadata'] ?? {}) as Record<string, unknown>;
    const accountId = typeof meta['account_id'] === 'string' ? meta['account_id'] : null;
    if (event.type === 'checkout.session.completed') {
      const customer = object['customer'];
      const reference = object['client_reference_id'];
      if (typeof customer !== 'string' || typeof reference !== 'string')
        return { id: event.id, type: 'ignored' };
      return { id: event.id, type: 'customer.linked', accountId: reference, customerId: customer };
    }
    if (event.type.startsWith('customer.subscription.')) {
      const items =
        (object['items'] as { data?: { price?: { id?: string }; current_period_end?: number }[] })
          ?.data ?? [];
      const periodEnd =
        (object['current_period_end'] as number | undefined) ?? items[0]?.current_period_end;
      return {
        id: event.id,
        type: 'subscription.changed',
        accountId,
        customerId: String(object['customer'] ?? ''),
        subscriptionId: String(object['id'] ?? ''),
        status:
          event.type === 'customer.subscription.deleted' ? 'canceled' : toStatus(object['status']),
        priceId: items[0]?.price?.id ?? null,
        currentPeriodEnd: typeof periodEnd === 'number' ? periodEnd * 1000 : null,
        occurredAt: typeof event.created === 'number' ? event.created * 1000 : this.clock(),
      };
    }
    return { id: event.id, type: 'ignored' };
  }
}
