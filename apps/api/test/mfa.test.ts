import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, totpAt, totpStep } from '../src/core/totp.ts';
import { ApiClient, databaseAvailable, type Harness, startHarness } from './harness.ts';

const available = await databaseAvailable();

describe('totp', () => {
  it('matches the RFC 6238 SHA-1 test vectors and round-trips base32', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    expect(totpAt(secret, Math.floor(59 / 30))).toBe('287082');
    expect(totpAt(secret, Math.floor(1111111109 / 30))).toBe('081804');
    expect(totpAt(secret, Math.floor(2000000000 / 30))).toBe('279037');
    expect(base32Decode(secret).toString()).toBe('12345678901234567890');
  });
});

describe.skipIf(!available)('two-step verification', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(() => h?.close());

  const codeFor = (secret: string, offset = 0) => totpAt(secret, totpStep(h.clock.now) + offset);

  it('enables TOTP, then requires it at login with replay protection and single-use recovery codes', async () => {
    const client = new ApiClient(h);
    const email = 'mfa@example.com';
    await client.login(email);
    const setup = (await client.call('POST', '/v1/account/mfa/setup')).json as {
      secret: string;
      uri: string;
    };
    expect(setup.uri).toContain('otpauth://totp/');
    expect(
      (await client.call('POST', '/v1/account/mfa/enable', { code: '000000' })).json['error'],
    ).toBe('invalid_mfa_code');
    const enabled = await client.call('POST', '/v1/account/mfa/enable', {
      code: codeFor(setup.secret),
    });
    const recovery = enabled.json['recoveryCodes'] as string[];
    expect(recovery).toHaveLength(10);
    expect((await client.call('GET', '/v1/account')).json['mfa']).toEqual({
      enabled: true,
      recoveryCodesLeft: 10,
    });
    const stored = await h.container.db.one<{ totp_secret: string }>(
      'SELECT totp_secret FROM accounts WHERE email = $1',
      [email],
    );
    expect(stored!.totp_secret).not.toContain(setup.secret);

    const login = new ApiClient(h);
    await login.requestCode(email);
    const emailCode = /\b(\d{6})\b/.exec(h.mailer.last(email)!.subject)![1];
    const first = await login.call('POST', '/v1/auth/verify', { email, code: emailCode });
    expect(first.json).toMatchObject({ mfaRequired: true });
    expect(first.json['token']).toBeUndefined();
    const ticket = first.json['ticket'] as string;
    expect(
      (await login.call('POST', '/v1/auth/mfa', { ticket, code: codeFor(setup.secret) })).status,
    ).toBe(400);
    h.clock.now += 30_000;
    const ok = await login.call('POST', '/v1/auth/mfa', { ticket, code: codeFor(setup.secret) });
    expect(ok.status).toBe(200);
    expect(
      (await login.call('POST', '/v1/auth/mfa', { ticket, code: codeFor(setup.secret) })).status,
    ).toBe(400);
    expect(
      (await login.call('POST', '/v1/auth/mfa', { ticket, code: recovery[0]!.toLowerCase() }))
        .status,
    ).toBe(200);
    expect((await login.call('POST', '/v1/auth/mfa', { ticket, code: recovery[0] })).status).toBe(
      400,
    );
    expect(
      (await login.call('POST', '/v1/auth/mfa', { ticket: `${ticket}x`, code: recovery[1] }))
        .status,
    ).toBe(401);
    h.clock.now += 6 * 60_000;
    expect((await login.call('POST', '/v1/auth/mfa', { ticket, code: recovery[1] })).status).toBe(
      401,
    );

    expect((await client.call('POST', '/v1/account/mfa/disable', { code: '123456' })).status).toBe(
      400,
    );
    expect(
      (await client.call('POST', '/v1/account/mfa/disable', { code: recovery[2] })).status,
    ).toBe(204);
    expect((await client.call('GET', '/v1/account')).json['mfa']).toEqual({
      enabled: false,
      recoveryCodesLeft: 0,
    });
    const plain = await new ApiClient(h).login(email);
    expect(plain.json['token']).toBeDefined();
  });
});

describe.skipIf(!available)('server secret rotation', () => {
  it('keeps TOTP working with OMNORY_SECRET_PREVIOUS and re-seals with the new secret', async () => {
    const oldSecret = Buffer.alloc(32, 1).toString('base64');
    const newSecret = Buffer.alloc(32, 2).toString('base64');
    const before = await startHarness({ OMNORY_SECRET: oldSecret });
    const client = new ApiClient(before);
    await client.login('rotate@example.com');
    const setup = (await client.call('POST', '/v1/account/mfa/setup')).json as { secret: string };
    await client.call('POST', '/v1/account/mfa/enable', {
      code: totpAt(setup.secret, totpStep(before.clock.now)),
    });
    const sealed = await before.container.db.one<{ totp_secret: string }>(
      'SELECT totp_secret FROM accounts WHERE email = $1',
      ['rotate@example.com'],
    );
    await before.close();

    const after = await startHarness({
      OMNORY_SECRET: newSecret,
      OMNORY_SECRET_PREVIOUS: oldSecret,
    });
    try {
      const { db } = after.container;
      const id = '00000000-0000-4000-8000-000000000001';
      await db.query(
        'INSERT INTO accounts (id, email, created_at, totp_secret, totp_enabled_at, totp_last_step) VALUES ($1, $2, 0, $3, 1, 0)',
        [id, 'rotate@example.com', sealed!.totp_secret],
      );
      const login = new ApiClient(after);
      await login.requestCode('rotate@example.com');
      const code = /\b(\d{6})\b/.exec(after.mailer.last('rotate@example.com')!.subject)![1];
      const step = await login.call('POST', '/v1/auth/verify', {
        email: 'rotate@example.com',
        code,
      });
      const ok = await login.call('POST', '/v1/auth/mfa', {
        ticket: step.json['ticket'],
        code: totpAt(setup.secret, totpStep(after.clock.now) + 1),
      });
      expect(ok.status).toBe(200);
      const resealed = await db.one<{ totp_secret: string }>(
        'SELECT totp_secret FROM accounts WHERE id = $1',
        [id],
      );
      expect(resealed!.totp_secret).not.toBe(sealed!.totp_secret);
    } finally {
      await after.close();
    }
  });
});
