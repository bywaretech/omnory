import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ApiClient,
  databaseAvailable,
  type Harness,
  hex,
  newDevice,
  startHarness,
} from './harness.ts';
import { profileInput, policyInput } from '../src/core/account-settings.ts';
import { totpAt, totpStep } from '../src/core/totp.ts';

const available = await databaseAvailable();
const BR = { 'x-forwarded-for': '200.1.1.1' };
const US = { 'x-forwarded-for': '8.8.8.8' };
const UNKNOWN = { 'x-forwarded-for': '192.0.2.1', 'cf-ipcountry': 'BR' };
const photo =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXwAAAABJRU5ErkJggg==';

it('validates profiles and ISO country lists at the server boundary', () => {
  expect(() => profileInput({ name: '  ' })).toThrow('invalid_profile');
  expect(() => profileInput({ name: 'A', avatar: 'https://attacker.test/photo' })).toThrow(
    'invalid_avatar',
  );
  expect(() => profileInput({ name: 'A', avatar: 'data:image/png;base64,PHN2Zz4=' })).toThrow(
    'invalid_avatar',
  );
  expect(() => profileInput({ name: 'A', avatar: 'data:image/svg+xml;base64,PHN2Zz4=' })).toThrow(
    'invalid_avatar',
  );
  expect(profileInput({ name: 'A', avatar: 'avatar:v1:bloom:11:9999' })).toEqual({
    name: 'A',
    avatar: 'avatar:v1:bloom:11:9999',
  });
  for (const avatar of [
    'avatar:v1:bloom:12:1',
    'avatar:v1:other:1:1',
    'avatar:v1:bloom:1:10000',
    'avatar:v1:bloom:01:1',
    'avatar:v2:bloom:1:1',
    'avatar:v1:bloom:1:1\n',
  ])
    expect(() => profileInput({ name: 'A', avatar })).toThrow('invalid_avatar');
  expect(() => policyInput({ loginCountries: ['ZZ'], backupCountries: [] })).toThrow(
    'invalid_countries',
  );
  expect(() => policyInput({ loginCountries: 'BR', backupCountries: [] })).toThrow(
    'invalid_countries',
  );
  expect(policyInput({ loginCountries: ['BR', 'BR'], backupCountries: [] })).toEqual({
    loginCountries: ['BR'],
    backupCountries: [],
  });
});

describe.skipIf(!available)('profile and regional access enforcement', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness(
      { OMNORY_TRUST_PROXY: '1' },
      { countryLookup: (ip) => (ip === '200.1.1.1' ? 'BR' : ip === '8.8.8.8' ? 'US' : null) },
    );
  });
  afterAll(() => h?.close());

  async function verify(
    client: ApiClient,
    email: string,
    headers: Record<string, string>,
    profile?: unknown,
  ) {
    await client.requestCode(email);
    const code = /\b(\d{6})\b/.exec(h.mailer.last(email)!.subject)![1]!;
    return client.call('POST', '/v1/auth/verify', { email, code, profile }, headers);
  }

  it('creates a profile only for a new account, supports editing/removing photos and exports it', async () => {
    const client = new ApiClient(h);
    const login = await verify(client, 'profile@example.com', BR, {
      name: '  Ana Silva ',
      avatar: photo,
    });
    expect(login.status).toBe(200);
    client.token = login.json['token'] as string;
    expect(login.json['account']).toMatchObject({ profile: { name: 'Ana Silva', avatar: photo } });
    const again = await verify(new ApiClient(h), 'profile@example.com', BR, {
      name: 'Overwrite',
      avatar: null,
    });
    expect(again.json['account']).toMatchObject({ profile: { name: 'Ana Silva', avatar: photo } });
    expect(
      (await client.call('PUT', '/v1/account/profile', { name: 'Ana', avatar: null })).json,
    ).toMatchObject({ profile: { name: 'Ana', avatar: null } });
    expect((await client.call('GET', '/v1/account/export')).json['account']).toMatchObject({
      profile: { name: 'Ana', avatar: null },
    });
    expect(
      (await new ApiClient(h).call('PUT', '/v1/account/profile', { name: 'Intruder' })).status,
    ).toBe(401);
  });

  it('restricts new and existing account sessions and rejects locking out the current country', async () => {
    const client = new ApiClient(h);
    await client.login('regional-login@example.com');
    expect(
      (
        await client.call(
          'PUT',
          '/v1/account/access',
          { loginCountries: ['BR'], backupCountries: [] },
          US,
        )
      ).json['error'],
    ).toBe('region_lockout');
    expect(
      (
        await client.call(
          'PUT',
          '/v1/account/access',
          { loginCountries: ['BR'], backupCountries: [] },
          UNKNOWN,
        )
      ).json['error'],
    ).toBe('country_unknown');
    expect(
      (
        await client.call(
          'PUT',
          '/v1/account/access',
          { loginCountries: ['BR'], backupCountries: [] },
          BR,
        )
      ).status,
    ).toBe(200);
    expect((await client.call('GET', '/v1/account', undefined, US)).json['error']).toBe(
      'login_region_blocked',
    );
    expect((await client.call('GET', '/v1/account', undefined, UNKNOWN)).status).toBe(403);
    expect((await verify(new ApiClient(h), 'regional-login@example.com', US)).json['error']).toBe(
      'login_region_blocked',
    );
    expect((await verify(new ApiClient(h), 'regional-login@example.com', BR)).status).toBe(200);
    expect(
      (
        await client.call(
          'PUT',
          '/v1/account/access',
          { loginCountries: [], backupCountries: [] },
          BR,
        )
      ).status,
    ).toBe(200);
    expect((await client.call('GET', '/v1/account', undefined, US)).status).toBe(200);
  });

  it('blocks cloud exports, recovery, operations and attachments even with previously issued credentials', async () => {
    const client = new ApiClient(h);
    await client.login('regional-backup@example.com');
    const device = await newDevice(h, client);
    await device.call('POST', '/ops', { ops: [{ key: hex(1), ct: 'c2VjcmV0' }] });
    await device.call('PUT', `/blobs/${hex(2)}`, new Uint8Array(16), {
      'content-type': 'application/octet-stream',
    });
    expect(
      (
        await client.call(
          'PUT',
          '/v1/account/access',
          { loginCountries: [], backupCountries: ['BR'] },
          BR,
        )
      ).status,
    ).toBe(200);
    expect((await client.call('GET', '/v1/account', undefined, US)).status).toBe(200);
    for (const headers of [US, UNKNOWN]) {
      expect(
        (await client.call('GET', '/v1/account/export', undefined, headers)).json['error'],
      ).toBe('backup_region_blocked');
      expect((await device.call('GET', '/ops', undefined, headers)).json['error']).toBe(
        'backup_region_blocked',
      );
      expect((await device.call('GET', `/blobs/${hex(2)}`, undefined, headers)).status).toBe(403);
      expect(
        (await device.call('POST', '/devices/recover', { deviceName: 'Foreign' }, headers)).status,
      ).toBe(403);
    }
    expect((await device.call('GET', '/ops', undefined, BR)).status).toBe(200);
    expect((await device.call('GET', `/blobs/${hex(2)}`, undefined, BR)).status).toBe(200);
    expect((await client.call('GET', '/v1/account/export', undefined, BR)).status).toBe(200);
  });

  it('rechecks the country when completing MFA, even when the ticket was issued in an allowed country', async () => {
    const client = new ApiClient(h);
    await client.login('regional-mfa@example.com');
    const setup = await client.call('POST', '/v1/account/mfa/setup');
    const secret = setup.json['secret'] as string;
    const enabled = await client.call('POST', '/v1/account/mfa/enable', {
      code: totpAt(secret, totpStep(h.clock.now)),
    });
    await client.call(
      'PUT',
      '/v1/account/access',
      { loginCountries: ['BR'], backupCountries: [] },
      BR,
    );
    const mfa = await verify(client, 'regional-mfa@example.com', BR);
    expect(mfa.json['mfaRequired']).toBe(true);
    const recovery = (enabled.json['recoveryCodes'] as string[])[0];
    const body = { ticket: mfa.json['ticket'], code: recovery };
    expect((await client.call('POST', '/v1/auth/mfa', body, US)).json['error']).toBe(
      'login_region_blocked',
    );
    expect((await client.call('POST', '/v1/auth/mfa', body, BR)).status).toBe(200);
  });
});

describe.skipIf(!available)('GeoIP configuration boundary', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(() => h?.close());
  it('refuses to activate restrictions without GeoIP and ignores client-supplied country headers', async () => {
    const client = new ApiClient(h);
    await client.login('no-geo@example.com');
    expect(
      (await client.call('GET', '/v1/account/access', undefined, { 'cf-ipcountry': 'BR' })).json,
    ).toMatchObject({ available: false, currentCountry: null });
    expect(
      (
        await client.call('PUT', '/v1/account/access', {
          loginCountries: ['BR'],
          backupCountries: [],
        })
      ).json['error'],
    ).toBe('geo_unavailable');
  });
});

describe.skipIf(!available)('direct API IP trust boundary', () => {
  it('ignores forwarded IPs unless proxy trust is explicitly configured', async () => {
    const direct = await startHarness(
      {},
      { countryLookup: (ip) => (ip === '200.1.1.1' ? 'BR' : null) },
    );
    try {
      const client = new ApiClient(direct);
      await client.login('direct@example.com');
      expect((await client.call('GET', '/v1/account/access', undefined, BR)).json).toMatchObject({
        available: true,
        currentCountry: null,
      });
    } finally {
      await direct.close();
    }
  });
});
