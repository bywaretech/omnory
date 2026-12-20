import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config/env.ts';
import { createContainer, type Container, type Overrides } from '../src/container.ts';
import { createLogger, silentLogger } from '../src/core/logger.ts';
import { FakeBilling } from '../src/infra/billing/fake/fake.provider.ts';
import { MemoryBlobStore } from '../src/infra/blob-store/memory/memory.store.ts';
import { connect, migrate } from '../src/infra/database/database.ts';
import { MemoryMailer } from '../src/infra/mail/memory/memory.mailer.ts';
import { solveChallenge } from '../../../packages/api-client/src/challenge.ts';

const DATABASE_URL =
  process.env['OMNORY_TEST_DATABASE_URL'] ?? 'postgres://omnory:omnory@127.0.0.1:55432/omnory';

export async function databaseAvailable(): Promise<boolean> {
  const client = new pg.Client({ connectionString: DATABASE_URL, connectionTimeoutMillis: 1500 });
  try {
    await client.connect();
    return true;
  } catch {
    if (process.env['CI']) throw new Error(`Postgres is required in CI (${DATABASE_URL})`);
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}

export interface Harness {
  base: string;
  container: Container;
  blobs: MemoryBlobStore;
  mailer: MemoryMailer;
  billing: FakeBilling;
  clock: { now: number };
  close(): Promise<void>;
}

export async function startHarness(
  env: Record<string, string> = {},
  overrides: Pick<Overrides, 'countryLookup' | 'uploadPartBytes'> = {},
): Promise<Harness> {
  const schema = `t_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${schema}`);
  await admin.end();
  const db = connect(DATABASE_URL, 5, schema);
  await migrate(db);
  const config = loadConfig({
    OMNORY_DATABASE_URL: DATABASE_URL,
    OMNORY_PUBLIC_URL: 'http://app.test',
    OMNORY_API_BASE: 'http://api.test',
    OMNORY_DEV_ROUTES: '1',
    OMNORY_METRICS_TOKEN: 'metrics-token-for-tests',
    OMNORY_POW_BITS: '0',
    ...env,
  });
  const clock = { now: Date.UTC(2026, 10, 29, 12) };
  const blobs = new MemoryBlobStore();
  const mailer = new MemoryMailer();
  const billing = new FakeBilling('http://api.test', config.secret);
  const container = createContainer(config, {
    ...overrides,
    db,
    blobs,
    mailer,
    billing,
    logger: process.env['API_TEST_LOG']
      ? createLogger('error', (l) => process.stderr.write(l))
      : silentLogger,
    clock: () => clock.now,
  });
  const server = createApp(container);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    container,
    blobs,
    mailer,
    billing,
    clock,
    async close() {
      container.live.gateway.closeAll();
      await container.closeLive();
      await new Promise((resolve) => server.close(resolve));
      await db.close();
      const cleanup = new pg.Client({ connectionString: DATABASE_URL });
      await cleanup.connect();
      await cleanup.query(`DROP SCHEMA ${schema} CASCADE`);
      await cleanup.end();
    },
  };
}

export class ApiClient {
  token: string | null = null;

  constructor(private readonly h: Harness) {}

  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const response = await fetch(`${this.h.base}${path}`, {
      method,
      redirect: 'manual',
      headers: {
        ...(body !== undefined && !(body instanceof Uint8Array)
          ? { 'content-type': 'application/json' }
          : {}),
        ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
        ...headers,
      },
      body:
        body === undefined
          ? undefined
          : body instanceof Uint8Array
            ? (body as unknown as string)
            : JSON.stringify(body),
    });
    const text = await response.text();
    let json: Record<string, unknown>;
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      json = { raw: text };
    }
    return { status: response.status, json, headers: response.headers };
  }

  async requestCode(email: string, mode?: 'signin' | 'signup') {
    const challenge = (await this.call('GET', '/v1/auth/challenge')).json as {
      token: string;
      bits: number;
    };
    return this.call('POST', '/v1/auth/code', {
      email,
      ...(mode ? { mode } : {}),
      challenge: challenge.token,
      nonce: await solveChallenge(challenge.token, challenge.bits),
    });
  }

  async login(email: string) {
    await this.requestCode(email);
    const code = /\b(\d{6})\b/.exec(this.h.mailer.last(email)!.subject)![1];
    const result = await this.call('POST', '/v1/auth/verify', { email, code, label: 'test' });
    this.token = result.json['token'] as string;
    return result;
  }
}

export class DeviceClient {
  entitlement = '';

  constructor(
    private readonly h: Harness,
    private readonly account: ApiClient,
    readonly vaultId: string,
    readonly deviceId: string,
    private readonly secret: string,
  ) {}

  async refresh() {
    const r = await this.account.call('POST', '/v1/account/entitlements', {
      vaultId: this.vaultId,
    });
    this.entitlement = r.json['token'] as string;
    return r;
  }

  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const client = new ApiClient(this.h);
    client.token = `${this.deviceId}.${this.secret}`;
    return client.call(method, `/v1/vaults/${this.vaultId}${path}`, body, {
      'x-omnory-entitlement': this.entitlement,
      ...headers,
    });
  }
}

export async function newDevice(h: Harness, account: ApiClient): Promise<DeviceClient> {
  const created = await account.call('POST', '/v1/account/vaults', { deviceName: 'Laptop' });
  const { vaultId, deviceId, token } = created.json as Record<string, string>;
  const device = new DeviceClient(h, account, vaultId!, deviceId!, token!);
  await device.refresh();
  return device;
}

export const hex = (n: number) => n.toString(16).padStart(64, '0');
export const ct = (size: number) => 'A'.repeat(size);
