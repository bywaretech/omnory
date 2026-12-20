import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ApiClient,
  ct,
  databaseAvailable,
  type Harness,
  hex,
  newDevice,
  startHarness,
} from './harness.ts';

const available = await databaseAvailable();
const PLANS = JSON.stringify([
  {
    id: 'free',
    name: 'Free',
    limits: { storageBytes: 1000, devices: 1, fileBytes: 500, retentionDays: 7 },
  },
  {
    id: 'pro',
    name: 'Pro',
    priceLabel: 'R$ 19/mês',
    limits: { storageBytes: 100000, devices: 5, fileBytes: 50000, retentionDays: 30 },
  },
]);

describe.skipIf(!available)('plans and billing', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({
      OMNORY_PLANS_JSON: PLANS,
      OMNORY_ALLOWED_ORIGINS: 'http://dev.test:5173',
    });
  });
  afterAll(() => h?.close());

  async function subscribe(client: ApiClient) {
    const checkout = await client.call('POST', '/v1/billing/checkout', {
      planId: 'pro',
      successUrl: '/?billing=success',
    });
    expect(checkout.status).toBe(200);
    const url = new URL(checkout.json['url'] as string);
    const done = await fetch(`${h.base}${url.pathname}`, { redirect: 'manual' });
    expect(done.status).toBe(303);
    expect(done.headers.get('location')).toBe('http://app.test/?billing=success');
  }

  it('returns to any origin the API already trusts, and to no other', async () => {
    const client = new ApiClient(h);
    await client.login('return-url@example.com');
    const checkout = (successUrl: string) =>
      client.call('POST', '/v1/billing/checkout', { planId: 'pro', successUrl });
    expect((await checkout('http://dev.test:5173/?billing=success')).status).toBe(200);
    for (const hostile of ['http://dev.test:5174/', 'https://evil.test/', '//evil.test/'])
      expect((await checkout(hostile)).json['error']).toBe('invalid_return_url');
  });

  it('upgrades through checkout, raising entitlements immediately', async () => {
    const client = new ApiClient(h);
    await client.login('pay@example.com');
    const device = await newDevice(h, client);
    expect(
      (await device.call('POST', '/ops', { ops: [{ key: hex(1), ct: ct(2000) }] })).json['error'],
    ).toBe('quota_exceeded');
    expect((await client.call('GET', '/v1/plans')).json['plans']).toContainEqual(
      expect.objectContaining({ id: 'pro', purchasable: true, priceLabel: 'R$ 19/mês' }),
    );
    await subscribe(client);
    const me = await client.call('GET', '/v1/account');
    expect(me.json).toMatchObject({
      plan: { id: 'pro' },
      subscription: { status: 'active', planId: 'pro', provider: 'fake' },
    });
    await device.refresh();
    expect(
      (await device.call('POST', '/ops', { ops: [{ key: hex(1), ct: ct(2000) }] })).status,
    ).toBe(200);
    expect(
      (await client.call('POST', '/v1/billing/checkout', { planId: 'pro' })).json['error'],
    ).toBe('already_subscribed');
    expect(
      (await client.call('POST', '/v1/billing/checkout', { planId: 'free' })).json['error'],
    ).toBe('plan_not_purchasable');
    expect(
      (
        await client.call('POST', '/v1/billing/checkout', {
          planId: 'pro',
          successUrl: 'https://evil.test/',
        })
      ).json['error'],
    ).toBe('invalid_return_url');
    expect((await client.call('POST', '/v1/billing/portal', {})).json['url']).toBe(
      'http://app.test/',
    );
  });

  it('keeps the paid plan during the past-due grace period, then falls back to free without deleting data', async () => {
    const client = new ApiClient(h);
    await client.login('late@example.com');
    const device = await newDevice(h, client);
    await subscribe(client);
    await device.refresh();
    await device.call('POST', '/ops', { ops: [{ key: hex(1), ct: ct(3000) }] });
    await client.call('POST', '/v1/dev/billing/status', {
      email: 'late@example.com',
      status: 'past_due',
    });
    expect((await client.call('GET', '/v1/account')).json['plan']).toMatchObject({ id: 'pro' });
    h.clock.now += 8 * 24 * 60 * 60_000;
    await client.login('late@example.com');
    expect((await client.call('GET', '/v1/account')).json['plan']).toMatchObject({ id: 'free' });
    await device.refresh();
    expect(
      (await device.call('POST', '/ops', { ops: [{ key: hex(2), ct: ct(10) }] })).json['error'],
    ).toBe('quota_exceeded');
    expect((await device.call('GET', '/ops')).json['ops']).toHaveLength(1);
    await client.call('POST', '/v1/dev/billing/status', {
      email: 'late@example.com',
      status: 'active',
    });
    await device.refresh();
    expect((await device.call('POST', '/ops', { ops: [{ key: hex(2), ct: ct(10) }] })).status).toBe(
      200,
    );
    await client.call('POST', '/v1/dev/billing/status', {
      email: 'late@example.com',
      status: 'canceled',
    });
    expect((await client.call('GET', '/v1/account')).json['plan']).toMatchObject({ id: 'free' });
  });

  it('verifies webhook signatures and applies each provider event once', async () => {
    const client = new ApiClient(h);
    const login = await client.login('hook@example.com');
    const accountId = (login.json['account'] as { id: string }).id;
    const event = {
      id: `evt_${randomUUID()}`,
      type: 'subscription.changed',
      accountId,
      customerId: 'cus_hook',
      subscriptionId: 'sub_hook',
      status: 'active',
      priceId: 'fake_pro',
      currentPeriodEnd: null,
    };
    const body = JSON.stringify(event);
    const send = (signature: string) =>
      fetch(`${h.base}/v1/billing/webhook/fake`, {
        method: 'POST',
        body,
        headers: { 'x-fake-signature': signature },
      });
    expect((await send('bad')).status).toBe(400);
    expect((await send(h.billing.sign(body))).status).toBe(200);
    expect((await client.call('GET', '/v1/account')).json['plan']).toMatchObject({ id: 'pro' });
    await client.call('POST', '/v1/dev/billing/status', {
      email: 'hook@example.com',
      status: 'canceled',
    });
    expect((await send(h.billing.sign(body))).status).toBe(200);
    expect((await client.call('GET', '/v1/account')).json['plan']).toMatchObject({ id: 'free' });
    expect(
      (await fetch(`${h.base}/v1/billing/webhook/stripe`, { method: 'POST', body })).status,
    ).toBe(404);
  });

  it('ignores subscription events that arrive out of order', async () => {
    const client = new ApiClient(h);
    const login = await client.login('order@example.com');
    const accountId = (login.json['account'] as { id: string }).id;
    const event = (id: string, status: string, occurredAt: number) => ({
      id,
      type: 'subscription.changed',
      accountId,
      customerId: 'cus_order',
      subscriptionId: 'sub_order',
      status,
      priceId: 'fake_pro',
      currentPeriodEnd: null,
      occurredAt,
    });
    const send = (body: object) => {
      const raw = JSON.stringify(body);
      return fetch(`${h.base}/v1/billing/webhook/fake`, {
        method: 'POST',
        body: raw,
        headers: { 'x-fake-signature': h.billing.sign(raw) },
      });
    };
    await send(event('evt_new', 'canceled', 2000));
    await send(event('evt_old', 'active', 1000));
    expect((await client.call('GET', '/v1/account')).json).toMatchObject({
      plan: { id: 'free' },
      subscription: { status: 'canceled' },
    });
    await send(event('evt_newer', 'active', 3000));
    expect((await client.call('GET', '/v1/account')).json['plan']).toMatchObject({ id: 'pro' });
  });
});

describe.skipIf(!available)('self-hosted mode', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ OMNORY_PLANS: 'off' });
  });
  afterAll(() => h?.close());

  it('disables plans and billing and grants generous limits', async () => {
    const client = new ApiClient(h);
    await client.login('self@example.com');
    expect((await client.call('GET', '/v1/plans')).json).toMatchObject({
      enabled: false,
      plans: [],
    });
    expect((await client.call('GET', '/v1/account')).json['plan']).toMatchObject({
      id: 'self-hosted',
    });
    expect((await client.call('POST', '/v1/billing/checkout', { planId: 'pro' })).status).toBe(404);
    const device = await newDevice(h, client);
    expect(
      (await device.call('POST', '/ops', { ops: [{ key: hex(1), ct: ct(100_000) }] })).status,
    ).toBe(200);
  });
});
