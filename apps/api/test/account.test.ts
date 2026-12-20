import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ApiClient,
  databaseAvailable,
  type Harness,
  hex,
  newDevice,
  startHarness,
} from './harness.ts';

const available = await databaseAvailable();

describe.skipIf(!available)('account data rights', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(() => h?.close());

  it('exports account metadata without any vault content', async () => {
    const client = new ApiClient(h);
    await client.login('export@example.com');
    const device = await newDevice(h, client);
    await device.call('POST', '/ops', { ops: [{ key: hex(1), ct: 'c2VjcmV0' }] });
    const exported = await client.call('GET', '/v1/account/export');
    expect(exported.headers.get('content-disposition')).toContain('omnory-account.json');
    expect(exported.json).toMatchObject({
      format: 'omnory-account-export',
      account: { email: 'export@example.com' },
      usage: { usedBytes: 8 },
    });
    expect(exported.json['sessions']).toHaveLength(1);
    expect(exported.json['devices']).toEqual([
      expect.objectContaining({ name: 'Laptop', revoked: false }),
    ]);
    expect(JSON.stringify(exported.json)).not.toContain('c2VjcmV0');
  });

  it('deletes the account, its vaults, sessions and stored objects after explicit confirmation', async () => {
    const client = new ApiClient(h);
    const login = await client.login('erase@example.com');
    const first = (login.json['account'] as { id: string }).id;
    const device = await newDevice(h, client);
    await device.call('PUT', `/blobs/${hex(7)}`, new Uint8Array(64), {
      'content-type': 'application/octet-stream',
    });
    expect(
      (await client.call('DELETE', '/v1/account', { confirm: 'other@example.com' })).json['error'],
    ).toBe('confirmation_mismatch');
    expect(
      (await client.call('DELETE', '/v1/account', { confirm: 'erase@example.com' })).status,
    ).toBe(204);
    expect((await client.call('GET', '/v1/account')).status).toBe(401);
    expect((await device.call('GET', '/ops')).status).toBe(401);
    await h.container.services.maintenance.sweep(h.clock.now);
    expect(h.blobs.objects.size).toBe(0);
    const again = await new ApiClient(h).login('erase@example.com');
    expect((again.json['account'] as { id: string }).id).not.toBe(first);
  });

  it('cancels an active subscription before deleting the account', async () => {
    const client = new ApiClient(h);
    await client.login('sub-erase@example.com');
    const checkout = await client.call('POST', '/v1/billing/checkout', { planId: 'pro' });
    await fetch(`${h.base}${new URL(checkout.json['url'] as string).pathname}`, {
      redirect: 'manual',
    });
    await client.call('DELETE', '/v1/account', { confirm: 'sub-erase@example.com' });
    expect(h.billing.canceled).toHaveLength(1);
  });
});
