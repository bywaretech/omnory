import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  StripeBilling,
  verifyStripeSignature,
} from '../src/infra/billing/stripe/stripe.provider.ts';

const SECRET = 'whsec_test_secret';
const sign = (body: string, t: number, secret = SECRET) =>
  `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;

describe('stripe provider', () => {
  const now = 1_800_000_000;

  it('verifies signatures with timestamp tolerance and rejects tampering', () => {
    const body = Buffer.from('{"id":"evt_1"}');
    expect(verifyStripeSignature(body, sign(body.toString(), now), SECRET, now)).toBe(true);
    expect(verifyStripeSignature(body, sign(body.toString(), now - 301), SECRET, now)).toBe(false);
    expect(
      verifyStripeSignature(body, sign(body.toString(), now, 'whsec_other'), SECRET, now),
    ).toBe(false);
    expect(
      verifyStripeSignature(Buffer.from('{"id":"evt_2"}'), sign(body.toString(), now), SECRET, now),
    ).toBe(false);
    expect(verifyStripeSignature(body, undefined, SECRET, now)).toBe(false);
  });

  it('maps checkout and subscription events to provider-agnostic billing events', () => {
    const stripe = new StripeBilling('sk_test_123', SECRET, vi.fn() as never, () => now * 1000);
    const parse = (event: object) => {
      const body = JSON.stringify(event);
      return stripe.parseWebhook(Buffer.from(body), { 'stripe-signature': sign(body, now) });
    };
    expect(
      parse({
        id: 'evt_a',
        type: 'checkout.session.completed',
        data: { object: { customer: 'cus_1', client_reference_id: 'acc' } },
      }),
    ).toEqual({ id: 'evt_a', type: 'customer.linked', accountId: 'acc', customerId: 'cus_1' });
    expect(
      parse({
        id: 'evt_b',
        type: 'customer.subscription.updated',
        data: {
          object: {
            id: 'sub_1',
            customer: 'cus_1',
            status: 'past_due',
            metadata: { account_id: 'acc' },
            items: { data: [{ price: { id: 'price_pro' }, current_period_end: now + 100 }] },
          },
        },
      }),
    ).toEqual({
      id: 'evt_b',
      type: 'subscription.changed',
      accountId: 'acc',
      customerId: 'cus_1',
      subscriptionId: 'sub_1',
      status: 'past_due',
      priceId: 'price_pro',
      currentPeriodEnd: (now + 100) * 1000,
      occurredAt: now * 1000,
    });
    expect(
      parse({
        id: 'evt_c',
        type: 'customer.subscription.deleted',
        data: { object: { id: 'sub_1', customer: 'cus_1', status: 'active' } },
      }),
    ).toMatchObject({ status: 'canceled' });
    expect(parse({ id: 'evt_d', type: 'invoice.paid', data: { object: {} } })).toEqual({
      id: 'evt_d',
      type: 'ignored',
    });
  });

  it('creates checkout sessions with account metadata and never trusts non-https URLs', async () => {
    const fetcher = vi.fn(
      async () => new Response(JSON.stringify({ url: 'https://checkout.stripe.com/c/1' })),
    );
    const stripe = new StripeBilling('sk_test_123', SECRET, fetcher as never);
    const result = await stripe.createCheckout({
      accountId: 'acc',
      email: 'a@example.com',
      customerId: null,
      priceId: 'price_pro',
      planId: 'pro',
      successUrl: 'https://app.test/ok',
      cancelUrl: 'https://app.test/no',
    });
    expect(result.url).toBe('https://checkout.stripe.com/c/1');
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.stripe.com/v1/checkout/sessions');
    const form = new URLSearchParams(init.body as string);
    expect(form.get('mode')).toBe('subscription');
    expect(form.get('customer_email')).toBe('a@example.com');
    expect(form.get('subscription_data[metadata][account_id]')).toBe('acc');
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ url: 'http://evil.test' })));
    await expect(
      stripe.createCheckout({
        priceId: 'p',
        accountId: 'a',
        email: 'e',
        customerId: 'c',
        planId: 'pro',
        successUrl: '',
        cancelUrl: '',
      }),
    ).rejects.toThrow();
    expect(() => new StripeBilling('pk_live_x', SECRET)).toThrow();
  });
});
