import { createHash, generateKeyPairSync, type KeyObject, randomBytes, sign } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiClient, databaseAvailable, type Harness, startHarness } from './harness.ts';

const available = await databaseAvailable();
const ORIGIN = 'http://app.test';
const RP_ID = 'app.test';

const b64url = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');
const sha256 = (data: Uint8Array | string) => createHash('sha256').update(data).digest();

function cbor(value: unknown): Buffer {
  const head = (major: number, n: number) => {
    if (n < 24) return Buffer.from([(major << 5) | n]);
    if (n < 256) return Buffer.from([(major << 5) | 24, n]);
    const b = Buffer.alloc(3);
    b[0] = (major << 5) | 25;
    b.writeUInt16BE(n, 1);
    return b;
  };
  if (typeof value === 'number') return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === 'string') {
    const bytes = Buffer.from(value);
    return Buffer.concat([head(3, bytes.length), bytes]);
  }
  if (value instanceof Uint8Array) return Buffer.concat([head(2, value.length), value]);
  if (value instanceof Map) {
    const parts: Buffer[] = [head(5, value.size)];
    for (const [k, v] of value) parts.push(cbor(k), cbor(v));
    return Buffer.concat(parts);
  }
  throw new Error('unsupported');
}

class SoftAuthenticator {
  readonly credentialId = randomBytes(32);
  private readonly key: KeyObject;
  private readonly publicJwk: { x: string; y: string };
  counter = 0;

  constructor(private readonly userVerified = true) {
    const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    this.key = pair.privateKey;
    this.publicJwk = pair.publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  }

  private flags(attested: boolean) {
    return (attested ? 0x40 : 0) | 0x01 | (this.userVerified ? 0x04 : 0);
  }

  private authData(attested: boolean, rpId = RP_ID) {
    const count = Buffer.alloc(4);
    count.writeUInt32BE(this.counter);
    const parts: Buffer[] = [sha256(rpId), Buffer.from([this.flags(attested)]), count];
    if (attested) {
      const cose = cbor(
        new Map<number, unknown>([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, Buffer.from(this.publicJwk.x, 'base64url')],
          [-3, Buffer.from(this.publicJwk.y, 'base64url')],
        ]),
      );
      const length = Buffer.alloc(2);
      length.writeUInt16BE(this.credentialId.length);
      parts.push(Buffer.alloc(16), length, this.credentialId, cose);
    }
    return Buffer.concat(parts);
  }

  create(challenge: string, origin = ORIGIN) {
    const clientDataJSON = Buffer.from(
      JSON.stringify({ type: 'webauthn.create', challenge, origin, crossOrigin: false }),
    );
    const attestationObject = cbor(
      new Map<string, unknown>([
        ['fmt', 'none'],
        ['attStmt', new Map()],
        ['authData', this.authData(true)],
      ]),
    );
    return {
      id: b64url(this.credentialId),
      rawId: b64url(this.credentialId),
      type: 'public-key',
      clientExtensionResults: {},
      response: {
        clientDataJSON: b64url(clientDataJSON),
        attestationObject: b64url(attestationObject),
        transports: ['internal'],
      },
    };
  }

  get(challenge: string, origin = ORIGIN, rpId = RP_ID) {
    this.counter++;
    const clientDataJSON = Buffer.from(
      JSON.stringify({ type: 'webauthn.get', challenge, origin, crossOrigin: false }),
    );
    const authenticatorData = this.authData(false, rpId);
    const signature = sign(
      'sha256',
      Buffer.concat([authenticatorData, sha256(clientDataJSON)]),
      this.key,
    );
    return {
      id: b64url(this.credentialId),
      rawId: b64url(this.credentialId),
      type: 'public-key',
      clientExtensionResults: {},
      response: {
        clientDataJSON: b64url(clientDataJSON),
        authenticatorData: b64url(authenticatorData),
        signature: b64url(signature),
      },
    };
  }
}

describe.skipIf(!available)('passkeys', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(() => h?.close());

  async function register(client: ApiClient, device: SoftAuthenticator, name = 'Notebook') {
    const start = (await client.call('POST', '/v1/account/passkeys/options')).json as {
      challengeId: string;
      options: { challenge: string; rp: { id: string }; authenticatorSelection: unknown };
    };
    return client.call('POST', '/v1/account/passkeys', {
      challengeId: start.challengeId,
      response: device.create(start.options.challenge),
      name,
    });
  }

  async function login(
    device: SoftAuthenticator,
    tamper?: (r: ReturnType<SoftAuthenticator['get']>) => void,
  ) {
    const anonymous = new ApiClient(h);
    const start = (await anonymous.call('POST', '/v1/auth/passkeys/login/options')).json as {
      challengeId: string;
      options: { challenge: string; rpId: string; userVerification: string };
    };
    expect(start.options.rpId).toBe(RP_ID);
    expect(start.options.userVerification).toBe('required');
    const response = device.get(start.options.challenge);
    tamper?.(response);
    return anonymous.call('POST', '/v1/auth/passkeys/login', {
      challengeId: start.challengeId,
      response,
      label: 'Chave',
    });
  }

  it('registers a passkey, signs in with it and keeps the challenge single use', async () => {
    const client = new ApiClient(h);
    await client.login('passkey@example.com');
    const device = new SoftAuthenticator();
    const created = await register(client, device);
    expect(created.status).toBe(201);
    expect(created.json['name']).toBe('Notebook');
    const listed = (await client.call('GET', '/v1/account/passkeys')).json['passkeys'] as {
      id: string;
    }[];
    expect(listed).toHaveLength(1);

    const signedIn = await login(device);
    expect(signedIn.status).toBe(200);
    expect((signedIn.json['account'] as { email: string }).email).toBe('passkey@example.com');
    const other = new ApiClient(h);
    other.token = signedIn.json['token'] as string;
    expect((await other.call('GET', '/v1/account/passkeys')).status).toBe(200);

    const anonymous = new ApiClient(h);
    const start = (await anonymous.call('POST', '/v1/auth/passkeys/login/options')).json as {
      challengeId: string;
      options: { challenge: string };
    };
    const response = device.get(start.options.challenge);
    const body = { challengeId: start.challengeId, response };
    expect((await anonymous.call('POST', '/v1/auth/passkeys/login', body)).status).toBe(200);
    expect((await anonymous.call('POST', '/v1/auth/passkeys/login', body)).status).toBe(400);
  });

  it('rejects forged, replayed, unverified and foreign-origin assertions', async () => {
    const client = new ApiClient(h);
    await client.login('passkey-attack@example.com');
    const device = new SoftAuthenticator();
    expect((await register(client, device)).status).toBe(201);

    expect((await login(new SoftAuthenticator())).status).toBe(401);
    expect(
      (
        await login(device, (r) => {
          r.response.signature = b64url(randomBytes(70));
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await login(device, (r) => {
          r.response.clientDataJSON = b64url(
            Buffer.from(
              JSON.stringify({
                type: 'webauthn.get',
                challenge: 'x',
                origin: 'https://evil.test',
              }),
            ),
          );
        })
      ).status,
    ).toBe(401);
    device.counter = 0;
    expect((await login(device)).status).toBe(200);
    device.counter = 0;
    expect((await login(device)).status).toBe(401);

    const unverified = new SoftAuthenticator(false);
    expect((await register(client, unverified)).status).toBe(400);
  });

  it('renames, removes, refuses duplicates and deletes passkeys with the account', async () => {
    const client = new ApiClient(h);
    const email = 'passkey-manage@example.com';
    await client.login(email);
    const device = new SoftAuthenticator();
    const created = await register(client, device);
    const id = created.json['id'] as string;
    expect((await register(client, device)).status).toBe(409);
    expect(
      (await client.call('PUT', `/v1/account/passkeys/${id}`, { name: '  Celular  ' })).status,
    ).toBe(204);
    const listed = (await client.call('GET', '/v1/account/passkeys')).json['passkeys'] as {
      name: string;
    }[];
    expect(listed[0]!.name).toBe('Celular');
    const exported = (await client.call('GET', '/v1/account/export')).json as {
      passkeys: { name: string }[];
    };
    expect(exported.passkeys[0]!.name).toBe('Celular');

    const stranger = new ApiClient(h);
    await stranger.login('passkey-stranger@example.com');
    expect((await stranger.call('DELETE', `/v1/account/passkeys/${id}`)).status).toBe(404);
    expect((await client.call('DELETE', `/v1/account/passkeys/${id}`)).status).toBe(204);
    expect((await login(device)).status).toBe(401);

    const again = new SoftAuthenticator();
    expect((await register(client, again)).status).toBe(201);
    expect((await client.call('DELETE', '/v1/account', { confirm: email })).status).toBe(204);
    expect((await login(again)).status).toBe(401);
  });

  it('is disabled when the public URL is an IP address', async () => {
    const ip = await startHarness({ OMNORY_PUBLIC_URL: 'http://127.0.0.1:4173' });
    try {
      const anonymous = new ApiClient(ip);
      const response = await anonymous.call('POST', '/v1/auth/passkeys/login/options');
      expect(response.status).toBe(503);
      expect(response.json['error']).toBe('passkeys_unavailable');
    } finally {
      await ip.close();
    }
  });
});
