import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { connect } from '../src/infra/database/database.ts';
import { PgLiveBridge } from '../src/infra/database/notifier.ts';
import { LiveHub } from '../src/services/live/live.hub.ts';
import {
  ApiClient,
  DeviceClient,
  databaseAvailable,
  hex,
  startHarness,
  ct,
  type Harness,
} from './harness.ts';

const available = await databaseAvailable();
const DATABASE_URL =
  process.env['OMNORY_TEST_DATABASE_URL'] ?? 'postgres://omnory:omnory@127.0.0.1:55432/omnory';

interface Frame {
  type: string;
  cursor?: number;
}

function open(h: Harness, vaultId: string, headers: Record<string, string> = {}) {
  const ws = new WebSocket(`${h.base.replace('http', 'ws')}/v1/vaults/${vaultId}/live`, {
    headers,
  });
  const frames: Frame[] = [];
  const waiters: (() => void)[] = [];
  ws.on('message', (data) => {
    frames.push(JSON.parse(data.toString()) as Frame);
    waiters.splice(0).forEach((w) => w());
  });
  const closed = new Promise<{ code: number; reason: string }>((resolve) =>
    ws.on('close', (code, reason) => resolve({ code, reason: reason.toString() })),
  );
  const next = async (type: string, timeout = 3000): Promise<Frame> => {
    const end = Date.now() + timeout;
    for (;;) {
      const index = frames.findIndex((f) => f.type === type);
      if (index >= 0) return frames.splice(index, 1)[0]!;
      if (Date.now() > end) throw new Error(`timeout waiting for ${type}`);
      await new Promise<void>((resolve) => {
        waiters.push(resolve);
        setTimeout(resolve, 100);
      });
    }
  };
  const opened = new Promise<void>((resolve, reject) => {
    ws.on('open', resolve);
    ws.on('error', reject);
    ws.on('unexpected-response', (_req, res) => reject(new Error(`http ${res.statusCode}`)));
  });
  return { ws, frames, closed, next, opened };
}

const auth = (device: DeviceClient, secret: string) =>
  JSON.stringify({
    type: 'auth',
    token: `${device.deviceId}.${secret}`,
    entitlement: device.entitlement,
  });

describe.skipIf(!available)('live notifications', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({
      OMNORY_RATE_LIMIT_MULTIPLIER: '20',
      OMNORY_LIVE_REVALIDATE_MS: '300',
    });
  });
  afterAll(() => h?.close());

  async function pair(email: string) {
    const owner = new ApiClient(h);
    await owner.login(email);
    const created = await owner.call('POST', '/v1/account/vaults', { deviceName: 'Laptop' });
    const first = created.json as Record<string, string>;
    const laptop = new DeviceClient(
      h,
      owner,
      first['vaultId']!,
      first['deviceId']!,
      first['token']!,
    );
    await laptop.refresh();
    const invite = (await laptop.call('POST', '/invites')).json as {
      inviteId: string;
      secret: string;
    };
    const joined = await new ApiClient(h).call(
      'POST',
      `/v1/vaults/${laptop.vaultId}/devices`,
      { ...invite, deviceName: 'Phone' },
      { 'x-omnory-entitlement': laptop.entitlement },
    );
    const phone = new DeviceClient(
      h,
      owner,
      laptop.vaultId,
      joined.json['deviceId'] as string,
      joined.json['token'] as string,
    );
    phone.entitlement = laptop.entitlement;
    return {
      owner,
      laptop,
      phone,
      laptopSecret: first['token']!,
      phoneSecret: joined.json['token'] as string,
    };
  }

  it('tells other devices about new operations but not the sender, and requires authentication', async () => {
    const { laptop, phone, laptopSecret, phoneSecret } = await pair('live-a@example.com');
    const phoneSocket = open(h, laptop.vaultId);
    const laptopSocket = open(h, laptop.vaultId);
    await Promise.all([phoneSocket.opened, laptopSocket.opened]);
    phoneSocket.ws.send(auth(phone, phoneSecret));
    laptopSocket.ws.send(auth(laptop, laptopSecret));
    await phoneSocket.next('ready');
    await laptopSocket.next('ready');

    const pushed = await laptop.call('POST', '/ops', { ops: [{ key: hex(1), ct: ct(10) }] });
    expect(pushed.status).toBe(200);
    const event = await phoneSocket.next('ops');
    expect(event.cursor).toBe(pushed.json['cursor']);
    await expect(laptopSocket.next('ops', 400)).rejects.toThrow('timeout');
    expect(JSON.stringify([phoneSocket.frames, event])).not.toContain(hex(1));

    phoneSocket.ws.close();
    laptopSocket.ws.close();
  });

  it('rejects bad credentials, bad frames and foreign origins without leaking detail', async () => {
    const { laptop } = await pair('live-b@example.com');
    const wrong = open(h, laptop.vaultId);
    await wrong.opened;
    wrong.ws.send(auth(laptop, 'x'.repeat(43)));
    expect((await wrong.closed).code).toBe(4401);

    const garbage = open(h, laptop.vaultId);
    await garbage.opened;
    garbage.ws.send('not json');
    expect((await garbage.closed).code).toBe(4400);

    const foreign = open(h, laptop.vaultId, { origin: 'https://evil.example' });
    await expect(foreign.opened).rejects.toThrow('http 403');

    const missing = open(h, '00000000-0000-4000-8000-000000000000');
    await missing.opened;
    missing.ws.send(
      JSON.stringify({
        type: 'auth',
        token: `${laptop.deviceId}.${'x'.repeat(43)}`,
        entitlement: 'x',
      }),
    );
    expect((await missing.closed).code).toBe(4401);
  });

  it('cuts off a device once it is revoked', async () => {
    const { laptop, phone, phoneSecret } = await pair('live-c@example.com');
    const socket = open(h, laptop.vaultId);
    await socket.opened;
    socket.ws.send(auth(phone, phoneSecret));
    await socket.next('ready');
    expect((await laptop.call('DELETE', `/devices/${phone.deviceId}`)).status).toBe(204);
    expect((await socket.closed).code).toBe(4401);
  });

  it('relays sealed frames between peers, stamps their identity and announces departures', async () => {
    const { laptop, phone, laptopSecret, phoneSecret } = await pair('live-e@example.com');
    const first = open(h, laptop.vaultId);
    const second = open(h, laptop.vaultId);
    await Promise.all([first.opened, second.opened]);
    first.ws.send(auth(laptop, laptopSecret));
    const self = (await first.next('ready')) as Frame & { self: string };
    second.ws.send(auth(phone, phoneSecret));
    const other = (await second.next('ready')) as Frame & { self: string };

    const joined = (await first.next('join')) as Frame & Record<string, unknown>;
    expect(joined['from']).toBe(other.self);
    expect(joined['role']).toBe('owner');
    expect(JSON.stringify(joined)).not.toContain('live-e@example.com');
    expect(((await second.next('join')) as Frame & { from: string }).from).toBe(self.self);

    first.ws.send(
      JSON.stringify({ type: 'relay', channel: 'presence', ct: 'c2VhbGVk', from: 'forged' }),
    );
    expect(await second.next('relay')).toEqual({
      type: 'relay',
      from: self.self,
      channel: 'presence',
      ct: 'c2VhbGVk',
    });
    await expect(first.next('relay', 300)).rejects.toThrow('timeout');
    first.ws.send(JSON.stringify({ type: 'relay', channel: 'other', ct: 'c2VhbGVk' }));
    first.ws.send(JSON.stringify({ type: 'relay', channel: 'doc', ct: '<script>' }));
    await expect(second.next('relay', 300)).rejects.toThrow('timeout');

    first.ws.close();
    expect(((await second.next('leave')) as Frame & { from: string }).from).toBe(self.self);
    second.ws.close();
  });

  it('refuses writes that would overwrite an unseen change', async () => {
    const { laptop, phone } = await pair('live-f@example.com');
    const first = await laptop.call('POST', '/ops', {
      ops: [{ key: hex(7), ct: ct(10), base: 0 }],
    });
    expect(first.status).toBe(200);
    const stale = await phone.call('POST', '/ops', { ops: [{ key: hex(7), ct: ct(12), base: 0 }] });
    expect(stale.status).toBe(409);
    expect(stale.json['error']).toBe('stale_ops');
    const caughtUp = await phone.call('POST', '/ops', {
      ops: [{ key: hex(7), ct: ct(12), base: first.json['cursor'] }],
    });
    expect(caughtUp.status).toBe(200);
    const own = await phone.call('POST', '/ops', { ops: [{ key: hex(7), ct: ct(14), base: 0 }] });
    expect(own.status).toBe(200);
    expect(
      (await phone.call('POST', '/ops', { ops: [{ key: hex(7), ct: ct(1), base: -1 }] })).status,
    ).toBe(400);
  });

  it('closes sockets that never authenticate', async () => {
    const { laptop } = await pair('live-d@example.com');
    const idle = open(h, laptop.vaultId);
    await idle.opened;
    const started = Date.now();
    const result = await idle.closed;
    expect(result.code).toBe(4408);
    expect(Date.now() - started).toBeLessThan(10_000);
  }, 15_000);
});

describe.skipIf(!available)('live bridge between API instances', () => {
  it('delivers notifications published by another instance through Postgres', async () => {
    const schema = `live_${randomBytes(4).toString('hex')}`;
    const admin = new pg.Client({ connectionString: DATABASE_URL });
    await admin.connect();
    await admin.query(`CREATE SCHEMA ${schema}`);
    const dbA = connect(DATABASE_URL, 2, schema);
    const dbB = connect(DATABASE_URL, 2, schema);
    const a = new LiveHub(new PgLiveBridge(DATABASE_URL, dbA, schema));
    const b = new LiveHub(new PgLiveBridge(DATABASE_URL, dbB, schema));
    try {
      const vault = '11111111-1111-4111-8111-111111111111';
      const seen: unknown[] = [];
      b.subscribe(vault, (event) => seen.push(event));
      for (let i = 0; i < 40 && seen.length === 0; i++) {
        a.publish(vault, 7, 'device-a');
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(seen[0]).toEqual({ kind: 'ops', cursor: 7, origin: 'device-a' });
      const peer = { type: 'relay', from: 'x', channel: 'presence', ct: 'AAAA' } as const;
      a.peer(vault, peer);
      for (let i = 0; i < 40 && seen.length < 2; i++)
        await new Promise((resolve) => setTimeout(resolve, 100));
      expect(seen.at(-1)).toEqual({ kind: 'peer', message: peer });
    } finally {
      await a.close();
      await b.close();
      await dbA.close();
      await dbB.close();
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      await admin.end();
    }
  });
});
