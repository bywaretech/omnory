import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ApiClient,
  ct,
  databaseAvailable,
  DeviceClient,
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
    limits: { storageBytes: 4000, devices: 2, fileBytes: 1500, retentionDays: 2 },
  },
  {
    id: 'pro',
    name: 'Pro',
    limits: { storageBytes: 100000, devices: 5, fileBytes: 50000, retentionDays: 30 },
  },
]);
const DAY = 24 * 60 * 60_000;

describe.skipIf(!available)('sync relay', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ OMNORY_PLANS_JSON: PLANS });
  });
  afterAll(() => h?.close());

  async function account(email: string) {
    const client = new ApiClient(h);
    await client.login(email);
    return client;
  }

  it('requires a session to create vaults and a valid entitlement plus device token for data', async () => {
    const anonymous = new ApiClient(h);
    expect((await anonymous.call('POST', '/v1/account/vaults', { deviceName: 'x' })).status).toBe(
      401,
    );
    const owner = await account('owner@example.com');
    const device = await newDevice(h, owner);
    expect((await device.call('POST', '/ops', { ops: [{ key: hex(1), ct: ct(10) }] })).status).toBe(
      200,
    );

    const saved = device.entitlement;
    device.entitlement = '';
    expect((await device.call('GET', '/ops')).json['error']).toBe('entitlement_required');
    device.entitlement = `${saved.split('.')[0]}.${'A'.repeat(86)}`;
    expect((await device.call('GET', '/ops')).status).toBe(401);
    device.entitlement = saved;
    h.clock.now += 16 * 60_000;
    expect((await device.call('GET', '/ops')).status).toBe(401);
    await device.refresh();

    const intruder = await account('intruder@example.com');
    expect(
      (await intruder.call('POST', '/v1/account/entitlements', { vaultId: device.vaultId })).status,
    ).toBe(403);
    const other = await newDevice(h, intruder);
    const forged = new DeviceClient(h, intruder, device.vaultId, other.deviceId, 'x'.repeat(43));
    forged.entitlement = other.entitlement;
    expect((await forged.call('GET', '/ops')).status).toBe(401);
  });

  it('pushes and pulls opaque ops with replacement, pagination and validation', async () => {
    const owner = await account('ops@example.com');
    const device = await newDevice(h, owner);
    const pushed = await device.call('POST', '/ops', {
      ops: [
        { key: hex(1), ct: ct(10) },
        { key: hex(2), ct: ct(20) },
      ],
    });
    expect(pushed.json['cursor']).toBeGreaterThan(0);
    await device.call('POST', '/ops', { ops: [{ key: hex(1), ct: ct(5) }] });
    const pulled = await device.call('GET', '/ops?since=0&limit=1');
    expect(pulled.json['more']).toBe(true);
    const all = await device.call('GET', '/ops?since=0');
    expect(
      (all.json['ops'] as { key: string; ct: string }[]).map((o) => [o.key, o.ct.length]),
    ).toEqual([
      [hex(2), 20],
      [hex(1), 5],
    ]);
    expect((await device.call('GET', '/usage')).json['usedBytes']).toBe(25);
    expect((await device.call('POST', '/ops', { ops: [{ key: 'bad', ct: 'x' }] })).status).toBe(
      400,
    );
    expect(
      (await device.call('POST', '/ops', { ops: [{ key: hex(3), ct: '<script>' }] })).status,
    ).toBe(400);
  });

  it('enforces storage quota per account without losing existing data, and allows shrinking', async () => {
    const owner = await account('quota@example.com');
    const device = await newDevice(h, owner);
    expect(
      (await device.call('POST', '/ops', { ops: [{ key: hex(1), ct: ct(3000) }] })).status,
    ).toBe(200);
    const over = await device.call('POST', '/ops', { ops: [{ key: hex(2), ct: ct(1500) }] });
    expect(over.status).toBe(402);
    expect(over.json).toMatchObject({ error: 'quota_exceeded', limitBytes: 4000, usedBytes: 3000 });
    expect(
      (await device.call('POST', '/ops', { ops: [{ key: hex(1), ct: ct(100) }] })).status,
    ).toBe(200);
    expect((await device.call('GET', '/usage')).json['usedBytes']).toBe(100);

    const second = await newDevice(h, owner);
    await device.call('POST', '/ops', { ops: [{ key: hex(1), ct: ct(3500) }] });
    await second.refresh();
    expect(
      (await second.call('POST', '/ops', { ops: [{ key: hex(9), ct: ct(600) }] })).json['error'],
    ).toBe('quota_exceeded');
  });

  it('pairs devices with single-use invites and enforces the plan device limit and revocation', async () => {
    const owner = await account('pair@example.com');
    const first = await newDevice(h, owner);
    const invite = (await first.call('POST', '/invites')).json as {
      inviteId: string;
      secret: string;
    };
    const join = (body: object, entitlement = first.entitlement) =>
      new ApiClient(h).call('POST', `/v1/vaults/${first.vaultId}/devices`, body, {
        'x-omnory-entitlement': entitlement,
      });
    expect(
      (
        await join({
          inviteId: invite.inviteId,
          secret: 'wrong-secret-wrong-secret',
          deviceName: 'B',
        })
      ).status,
    ).toBe(403);
    expect(
      (await join({ inviteId: invite.inviteId, secret: invite.secret, deviceName: 'B' })).status,
    ).toBe(403);

    const second = (await first.call('POST', '/invites')).json as {
      inviteId: string;
      secret: string;
    };
    const joined = await join({ ...second, deviceName: 'Phone' });
    expect(joined.status).toBe(201);
    const third = (await first.call('POST', '/invites')).json as {
      inviteId: string;
      secret: string;
    };
    const limited = await join({ ...third, deviceName: 'Tablet' });
    expect(limited.json).toMatchObject({ error: 'device_limit', limit: 2 });

    const phone = new DeviceClient(
      h,
      owner,
      first.vaultId,
      joined.json['deviceId'] as string,
      joined.json['token'] as string,
    );
    phone.entitlement = first.entitlement;
    expect((await phone.call('GET', '/ops')).status).toBe(200);
    expect((await first.call('DELETE', `/devices/${phone.deviceId}`)).status).toBe(204);
    expect((await phone.call('GET', '/ops')).status).toBe(401);
    const devices = (await first.call('GET', '/devices')).json['devices'] as { revoked: boolean }[];
    expect(devices.map((d) => d.revoked)).toEqual([false, true]);
    const fourth = (await first.call('POST', '/invites')).json as {
      inviteId: string;
      secret: string;
    };
    expect((await join({ ...fourth, deviceName: 'Tablet' })).status).toBe(201);
  });

  it('detects attachments that vanished from the object store, frees their quota and accepts them again', async () => {
    const owner = await account('verify@example.com');
    const device = await newDevice(h, owner);
    const headers = { 'content-type': 'application/octet-stream' };
    for (const n of [61, 62])
      await device.call('PUT', `/blobs/${hex(n)}`, new Uint8Array(500).fill(n), headers);
    expect((await device.call('GET', '/usage')).json['usedBytes']).toBe(1000);
    expect(
      (await device.call('POST', '/blobs/verify', { keys: [hex(61), hex(62), hex(63)] })).json,
    ).toEqual({ missing: [hex(63)] });
    h.blobs.objects.delete(`${device.vaultId}/${hex(62)}`);
    const verified = await device.call('POST', '/blobs/verify', { keys: [hex(61), hex(62)] });
    expect(verified.json).toEqual({ missing: [hex(62)] });
    expect((await device.call('GET', '/usage')).json['usedBytes']).toBe(500);
    const again = await device.call(
      'PUT',
      `/blobs/${hex(62)}`,
      new Uint8Array(500).fill(62),
      headers,
    );
    expect(again.status).toBe(204);
    expect(h.blobs.objects.get(`${device.vaultId}/${hex(62)}`)?.length).toBe(500);
    expect((await device.call('POST', '/blobs/verify', { keys: [hex(62)] })).json).toEqual({
      missing: [],
    });
    expect((await device.call('POST', '/blobs/verify', { keys: ['x'] })).status).toBe(400);
  });
  it('stores blobs in the object store with size limits, idempotent uploads and accurate usage', async () => {
    const owner = await account('blobs@example.com');
    const device = await newDevice(h, owner);
    const bytes = new Uint8Array(1000).fill(7);
    const put = await device.call('PUT', `/blobs/${hex(42)}`, bytes, {
      'content-type': 'application/octet-stream',
    });
    expect(put.status).toBe(204);
    expect(h.blobs.objects.get(`${device.vaultId}/${hex(42)}`)?.length).toBe(1000);
    await device.call('PUT', `/blobs/${hex(42)}`, bytes, {
      'content-type': 'application/octet-stream',
    });
    expect((await device.call('GET', '/usage')).json['usedBytes']).toBe(1000);
    const got = await fetch(`${h.base}/v1/vaults/${device.vaultId}/blobs/${hex(42)}`, {
      headers: {
        authorization: `Bearer ${(device as unknown as { deviceId: string }).deviceId}.${(device as unknown as { secret: string }).secret}`,
        'x-omnory-entitlement': device.entitlement,
      },
    });
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(bytes);

    const big = await device.call('PUT', `/blobs/${hex(43)}`, new Uint8Array(2000), {
      'content-type': 'application/octet-stream',
    });
    expect(big.json).toMatchObject({ error: 'file_too_large', limitBytes: 1500 });
    expect((await device.call('GET', `/blobs/${hex(44)}`)).status).toBe(404);
    for (const n of [50, 51, 52])
      await device.call('PUT', `/blobs/${hex(n)}`, new Uint8Array(1000), {
        'content-type': 'application/octet-stream',
      });
    const quota = await device.call('PUT', `/blobs/${hex(53)}`, new Uint8Array(1000), {
      'content-type': 'application/octet-stream',
    });
    expect(quota.json['error']).toBe('quota_exceeded');
    expect(h.blobs.objects.has(`${device.vaultId}/${hex(53)}`)).toBe(false);

    expect((await device.call('DELETE', `/blobs/${hex(50)}`)).status).toBe(204);
    expect((await device.call('GET', '/usage')).json['usedBytes']).toBe(3000);
    await h.container.services.maintenance.sweep(h.clock.now);
    expect(h.blobs.objects.has(`${device.vaultId}/${hex(50)}`)).toBe(false);
  });

  it('garbage-collects blobs no device retains only after the grace period and plan retention', async () => {
    const owner = await account('gc@example.com');
    const device = await newDevice(h, owner);
    for (const n of [1, 2])
      await device.call('PUT', `/blobs/${hex(n)}`, new Uint8Array(100), {
        'content-type': 'application/octet-stream',
      });
    expect((await device.call('POST', '/blobs/retain', { keys: [hex(1)] })).json).toEqual({
      restored: 0,
      orphaned: 0,
    });
    h.clock.now += 2 * 60 * 60_000;
    await device.refresh();
    expect((await device.call('POST', '/blobs/retain', { keys: [hex(1)] })).json).toEqual({
      restored: 0,
      orphaned: 1,
    });
    h.clock.now += 1 * DAY;
    await h.container.services.maintenance.sweep(h.clock.now);
    expect(h.blobs.objects.has(`${device.vaultId}/${hex(2)}`)).toBe(true);
    await device.refresh();
    expect(
      (await device.call('POST', '/blobs/retain', { keys: [hex(1), hex(2)] })).json['restored'],
    ).toBe(1);
    await device.call('POST', '/blobs/retain', { keys: [hex(1)] });
    h.clock.now += 3 * DAY;
    await h.container.services.maintenance.sweep(h.clock.now);
    expect(h.blobs.objects.has(`${device.vaultId}/${hex(2)}`)).toBe(false);
    expect(h.blobs.objects.has(`${device.vaultId}/${hex(1)}`)).toBe(true);
    await device.refresh();
    expect((await device.call('GET', '/usage')).json['usedBytes']).toBe(100);
    expect((await device.call('POST', '/blobs/retain', { keys: ['nope'] })).status).toBe(400);
  });

  it('limits vaults per account and deleting a vault removes its data', async () => {
    const owner = await account('vaults@example.com');
    const devices = [
      await newDevice(h, owner),
      await newDevice(h, owner),
      await newDevice(h, owner),
    ];
    expect(
      (await owner.call('POST', '/v1/account/vaults', { deviceName: 'x' })).json['error'],
    ).toBe('vault_limit');
    await devices[0]!.call('PUT', `/blobs/${hex(9)}`, new Uint8Array(10), {
      'content-type': 'application/octet-stream',
    });
    expect((await owner.call('DELETE', `/v1/account/vaults/${devices[0]!.vaultId}`)).status).toBe(
      204,
    );
    expect((await devices[0]!.call('GET', '/ops')).status).toBe(401);
    await h.container.services.maintenance.sweep(h.clock.now);
    expect(h.blobs.objects.has(`${devices[0]!.vaultId}/${hex(9)}`)).toBe(false);
  });

  it('lets the owner recover a device without an invite but enforces the device limit', async () => {
    const owner = await account('recover@example.com');
    const device = await newDevice(h, owner);
    const recover = (entitlement: string) =>
      new ApiClient(h).call(
        'POST',
        `/v1/vaults/${device.vaultId}/devices/recover`,
        { deviceName: 'Novo' },
        {
          'x-omnory-entitlement': entitlement,
        },
      );
    expect((await recover('')).status).toBe(401);
    const recovered = await recover(device.entitlement);
    expect(recovered.status).toBe(201);
    expect((await recover(device.entitlement)).json['error']).toBe('device_limit');
    const intruder = await account('recover-intruder@example.com');
    expect(
      (await intruder.call('POST', '/v1/account/entitlements', { vaultId: device.vaultId })).status,
    ).toBe(403);
  });
});
