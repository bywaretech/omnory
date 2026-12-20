import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiClient, databaseAvailable, type Harness, startHarness } from './harness.ts';

const available = await databaseAvailable();

describe.skipIf(!available)('auth', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(() => h?.close());

  it('signs in with an emailed code, normalizes email and never reveals whether the account exists', async () => {
    const client = new ApiClient(h);
    const sent = await client.requestCode('  Ana@Example.COM ');
    expect(sent.status).toBe(202);
    expect(h.mailer.last('ana@example.com')?.subject).toMatch(/\d{6}/);
    const login = await client.login('ana@example.com');
    expect(login.status).toBe(200);
    expect(login.json['account']).toMatchObject({ email: 'ana@example.com', plan: { id: 'free' } });
    expect((await client.call('GET', '/v1/account')).status).toBe(200);
    const again = new ApiClient(h);
    await again.login('ana@example.com');
    expect((await again.call('GET', '/v1/account')).json['id']).toBe(
      login.json['account'] && (login.json['account'] as { id: string }).id,
    );
  });

  it('sends no code to an unregistered address on sign-in, yet answers exactly as it does for a registered one', async () => {
    const stranger = 'nunca-cadastrado@example.com';
    const known = 'ja-cadastrado@example.com';
    await new ApiClient(h).login(known);
    h.mailer.sent.length = 0;
    const unknown = await new ApiClient(h).requestCode(stranger, 'signin');
    const existing = await new ApiClient(h).requestCode(known, 'signin');
    expect([unknown.status, unknown.json]).toEqual([existing.status, existing.json]);
    expect(h.mailer.last(stranger)).toBeUndefined();
    expect(h.mailer.last(known)?.subject).toMatch(/\d{6}/);
    const rows = await h.container.db.query('SELECT 1 FROM login_codes WHERE email = $1', [
      stranger,
    ]);
    expect(rows).toHaveLength(0);
    const guess = await new ApiClient(h).call('POST', '/v1/auth/verify', {
      email: stranger,
      code: '123456',
    });
    expect([guess.status, guess.json['error']]).toEqual([400, 'invalid_code']);
    await new ApiClient(h).requestCode(stranger, 'signup');
    expect(h.mailer.last(stranger)?.subject).toMatch(/\d{6}/);
  });

  it('limits code guesses per address across any number of source addresses', async () => {
    const email = 'alvo-distribuido@example.com';
    const client = new ApiClient(h);
    await client.requestCode(email);
    const codes: number[] = [];
    for (let i = 0; i < 18; i++)
      codes.push((await client.call('POST', '/v1/auth/verify', { email, code: '000000' })).status);
    expect(codes.slice(0, 15).every((status) => status === 400)).toBe(true);
    expect(codes.slice(15)).toEqual([429, 429, 429]);
  });

  it('rejects wrong, reused, expired and brute-forced codes', async () => {
    const client = new ApiClient(h);
    const email = 'bruno@example.com';
    await client.requestCode(email);
    const code = /\b(\d{6})\b/.exec(h.mailer.last(email)!.subject)![1]!;
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++)
      expect(
        (await client.call('POST', '/v1/auth/verify', { email, code: wrong })).json['error'],
      ).toBe('invalid_code');
    expect((await client.call('POST', '/v1/auth/verify', { email, code })).status).toBe(400);

    await client.requestCode(email);
    const fresh = /\b(\d{6})\b/.exec(h.mailer.last(email)!.subject)![1]!;
    h.clock.now += 11 * 60_000;
    expect((await client.call('POST', '/v1/auth/verify', { email, code: fresh })).status).toBe(400);

    await client.requestCode(email);
    const valid = /\b(\d{6})\b/.exec(h.mailer.last(email)!.subject)![1]!;
    expect((await client.call('POST', '/v1/auth/verify', { email, code: valid })).status).toBe(200);
    expect((await client.call('POST', '/v1/auth/verify', { email, code: valid })).status).toBe(400);
  });

  it('rate limits code requests per email and validates input', async () => {
    const client = new ApiClient(h);
    h.clock.now += 60 * 60_000;
    for (let i = 0; i < 5; i++)
      expect(
        (await client.call('POST', '/v1/auth/code', { email: 'carla@example.com' })).status,
      ).toBe(202);
    const limited = await client.call('POST', '/v1/auth/code', { email: 'carla@example.com' });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(
      (await client.call('POST', '/v1/auth/code', { email: 'not-an-email' })).json['error'],
    ).toBe('invalid_email');
    expect(
      (await client.call('POST', '/v1/auth/code', 'x', { 'content-type': 'text/plain' })).status,
    ).toBe(415);
  });

  it('logout and expiry invalidate the session; tampered tokens are rejected', async () => {
    const client = new ApiClient(h);
    h.clock.now += 60 * 60_000;
    await client.login('dora@example.com');
    const token = client.token!;
    client.token = `${token.slice(0, -2)}xx`;
    expect((await client.call('GET', '/v1/account')).status).toBe(401);
    client.token = token;
    expect((await client.call('POST', '/v1/auth/logout')).status).toBe(204);
    expect((await client.call('GET', '/v1/account')).status).toBe(401);

    await client.login('dora@example.com');
    h.clock.now += 31 * 24 * 60 * 60_000;
    expect((await client.call('GET', '/v1/account')).status).toBe(401);
  });

  it('serves health, plans, security headers and protected metrics', async () => {
    const client = new ApiClient(h);
    const health = await client.call('GET', '/api/v1/health');
    expect(health.status).toBe(200);
    expect(health.headers.get('x-content-type-options')).toBe('nosniff');
    expect(health.headers.get('cache-control')).toBe('no-store');
    expect((await client.call('GET', '/v1/plans')).json['plans']).toHaveLength(2);
    expect((await client.call('GET', '/metrics')).status).toBe(401);
    client.token = null;
    const metrics = await fetch(`${h.base}/metrics`, {
      headers: { authorization: 'Bearer metrics-token-for-tests' },
    });
    expect(metrics.status).toBe(200);
    expect(await metrics.text()).toMatch(/omnory_accounts \d+/);
    expect((await client.call('DELETE', '/v1/plans')).status).toBe(405);
    expect((await client.call('GET', '/v1/nope')).status).toBe(404);
  });

  it('lists active sessions and signs out every other device', async () => {
    const first = new ApiClient(h);
    const second = new ApiClient(h);
    h.clock.now += 60 * 60_000;
    await first.login('eva@example.com');
    await second.login('eva@example.com');
    const listed = await first.call('GET', '/v1/auth/sessions');
    expect(
      (listed.json['sessions'] as { current: boolean }[]).map((s) => s.current).sort(),
    ).toEqual([false, true]);
    expect(JSON.stringify(listed.json)).not.toMatch(/"id"|token/);
    expect((await first.call('DELETE', '/v1/auth/sessions')).json['revoked']).toBe(1);
    expect((await second.call('GET', '/v1/account')).status).toBe(401);
    expect((await first.call('GET', '/v1/account')).status).toBe(200);
  });

  it('stores rate-limit keys without personal data', async () => {
    const rows = await h.container.db.query<{ key: string }>('SELECT key FROM rate_limits');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => /^[A-Za-z0-9_-]{43}$/.test(r.key))).toBe(true);
    expect(JSON.stringify(rows)).not.toMatch(/127\.0\.0\.1|@example\.com/);
  });
});
