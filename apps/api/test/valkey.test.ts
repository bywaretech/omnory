import { randomBytes } from 'node:crypto';
import { Redis } from 'iovalkey';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { silentLogger } from '../src/core/logger.ts';
import { loadConfig } from '../src/config/env.ts';
import { ValkeyLiveBridge } from '../src/infra/valkey/live-bridge.ts';
import { LiveHub, type LiveEvent } from '../src/services/live/live.hub.ts';
import { ApiClient, databaseAvailable, startHarness, type Harness } from './harness.ts';

const VALKEY_URL = process.env['OMNORY_TEST_VALKEY_URL'] ?? 'redis://127.0.0.1:56379';
const DOWN_URL = 'redis://127.0.0.1:1';

async function valkeyAvailable(): Promise<boolean> {
  const client = new Redis(VALKEY_URL, { lazyConnect: true, retryStrategy: () => null });
  client.on('error', () => undefined);
  try {
    await client.connect();
    return true;
  } catch {
    if (process.env['CI']) throw new Error(`Valkey is required in CI (${VALKEY_URL})`);
    return false;
  } finally {
    client.disconnect();
  }
}

const database = await databaseAvailable();
const valkey = await valkeyAvailable();
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const counted = async (h: Harness) =>
  Number(
    (
      await h.container.db.one<{ n: string }>(
        'SELECT coalesce(sum(count), 0) AS n FROM rate_limits',
      )
    )?.n,
  );

const throttle = (h: Harness, key: string, max = 2) =>
  h.container.services.rateLimits.throttle(key, max, 60_000, h.clock.now);

describe('Valkey configuration', () => {
  const base = { OMNORY_DATABASE_URL: 'postgres://x' };

  it('is optional and only accepts redis URLs', () => {
    expect(loadConfig(base).valkeyUrl).toBeNull();
    expect(loadConfig({ ...base, OMNORY_VALKEY_URL: VALKEY_URL }).valkeyUrl).toBe(VALKEY_URL);
    expect(() => loadConfig({ ...base, OMNORY_VALKEY_URL: 'http://:secret@host' })).toThrow(
      /^OMNORY_VALKEY_URL must be/,
    );
  });
});

describe.skipIf(!database || !valkey)('rate limits in Valkey', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ OMNORY_VALKEY_URL: VALKEY_URL });
    await pause(200);
  });
  afterAll(() => h.close());

  it('enforces traffic limits without writing to Postgres', async () => {
    const key = `test:${randomBytes(8).toString('hex')}`;
    const before = await counted(h);
    await throttle(h, key);
    await throttle(h, key);
    await expect(throttle(h, key)).rejects.toMatchObject({ status: 429, code: 'rate_limited' });
    expect(await counted(h)).toBe(before);
  });

  it('keeps brute-force limits in Postgres', async () => {
    const before = await counted(h);
    const client = new ApiClient(h);
    await client.requestCode('valkey@example.com', 'signup');
    expect(await counted(h)).toBeGreaterThan(before);
  });
});

describe.skipIf(!database)('rate limits while Valkey is down', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ OMNORY_VALKEY_URL: DOWN_URL });
  });
  afterAll(() => h.close());

  it('falls back to Postgres and keeps enforcing the limit', async () => {
    await throttle(h, 'down');
    await throttle(h, 'down');
    await expect(throttle(h, 'down')).rejects.toMatchObject({ status: 429 });
    expect(await counted(h)).toBe(3);
  });

  it('still delivers live events to local sockets', async () => {
    const vault = '22222222-2222-4222-8222-222222222222';
    const seen: LiveEvent[] = [];
    h.container.live.hub.subscribe(vault, (event) => seen.push(event));
    h.container.live.hub.publish(vault, 3, 'device-a');
    for (let i = 0; i < 40 && !seen.length; i++) await pause(50);
    expect(seen).toEqual([{ kind: 'ops', cursor: 3, origin: 'device-a' }]);
  });
});

describe.skipIf(!valkey)('live bridge through Valkey', () => {
  it('delivers to other instances in order, including frames above the NOTIFY limit', async () => {
    const channel = `test:${randomBytes(6).toString('hex')}`;
    const a = new LiveHub(new ValkeyLiveBridge(VALKEY_URL, channel, silentLogger));
    const b = new LiveHub(new ValkeyLiveBridge(VALKEY_URL, channel, silentLogger));
    try {
      const vault = '11111111-1111-4111-8111-111111111111';
      const seen: LiveEvent[] = [];
      b.subscribe(vault, (event) => seen.push(event));
      await pause(300);
      const frames = ['A'.repeat(4), 'B'.repeat(200_000), 'C'.repeat(4)];
      for (const ct of frames) a.peer(vault, { type: 'relay', from: 'x', channel: 'doc', ct });
      for (let i = 0; i < 60 && seen.length < frames.length; i++) await pause(50);
      expect(seen.map((e) => (e.kind === 'peer' ? e.message['ct'] : null))).toEqual(frames);
    } finally {
      await a.close();
      await b.close();
    }
  });
});
