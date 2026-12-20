import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ApiClient,
  databaseAvailable,
  hex,
  newDevice,
  startHarness,
  type Harness,
} from './harness.ts';
import { randomBytes } from 'node:crypto';
import WebSocket from 'ws';
const available = await databaseAvailable();
const syncKey = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
describe.skipIf(!available)('workspace sharing access boundaries', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ OMNORY_RATE_LIMIT_MULTIPLIER: '20' });
  });
  afterAll(() => h?.close());
  async function setup(label: string, role: 'viewer' | 'editor', email: string | null = null) {
    const owner = new ApiClient(h);
    await owner.login(`${label}@example.com`);
    const device = await newDevice(h, owner);
    const secured = {
      salt: randomBytes(16).toString('base64'),
      proof: randomBytes(32).toString('hex'),
      wrappedKey: randomBytes(73).toString('base64'),
    };
    const created = await owner.call('POST', `/v1/account/vaults/${device.vaultId}/shares`, {
      ...secured,
      role,
      email,
      expiresAt: h.clock.now + 86400_000,
    });
    expect(created.status).toBe(201);
    return { owner, device, secured, id: created.json['id'] as string };
  }
  async function accept(c: ApiClient, id: string, proof: string) {
    return c.call('POST', `/v1/shares/${id}/accept`, { proof, deviceName: 'Collaborator' });
  }
  async function sharedCall(
    c: ApiClient,
    a: Record<string, unknown>,
    path: string,
    method = 'GET',
    body?: unknown,
  ) {
    const grant = await c.call('POST', '/v1/account/entitlements', {
      vaultId: a['vaultId'],
      shareId: a['shareId'],
    });
    const req = new ApiClient(h);
    req.token = `${a['deviceId']}.${a['token']}`;
    return req.call(method, `/v1/vaults/${a['vaultId']}${path}`, body, {
      'x-omnory-entitlement': grant.json['token'] as string,
    });
  }
  it('requires a free account for editing, rejects a wrong password and allows actual shared writes without ownership', async () => {
    const { owner, device, secured, id } = await setup('owner-editor', 'editor');
    expect((await accept(new ApiClient(h), id, secured.proof)).status).toBe(401);
    const ownAccept = await accept(owner, id, secured.proof);
    expect([ownAccept.status, ownAccept.json['error']]).toEqual([403, 'share_own']);
    const ownChallenge = await owner.call('POST', `/v1/shares/${id}/challenge`, {});
    expect(ownChallenge.json['own']).toBe(true);
    const exported = await owner.call('GET', '/v1/account/export');
    expect(exported.json['sharing']).toEqual([
      expect.objectContaining({ id, role: 'editor', owned: true }),
    ]);
    expect(JSON.stringify(exported.json)).not.toContain(secured.proof);
    expect(JSON.stringify(exported.json)).not.toContain(secured.wrappedKey);
    const editor = new ApiClient(h);
    await editor.login('collaborator@example.com');
    expect((await accept(editor, id, '0'.repeat(64))).json['error']).toBe('share_password');
    const accepted = await accept(editor, id, secured.proof);
    expect(accepted.status).toBe(201);
    expect(JSON.stringify(accepted.json)).not.toContain(syncKey);
    expect(
      (
        await sharedCall(editor, accepted.json, '/ops', 'POST', {
          ops: [{ key: hex(700), ct: 'ZWRpdA==' }],
        })
      ).status,
    ).toBe(200);
    expect((await device.call('GET', '/ops')).json['ops']).toEqual(
      expect.arrayContaining([expect.objectContaining({ key: hex(700) })]),
    );
    const begun = await sharedCall(editor, accepted.json, `/blobs/${hex(701)}/upload`, 'POST', {
      size: 10,
    });
    expect(begun.status).toBe(200);
    expect((await editor.call('DELETE', `/v1/account/vaults/${device.vaultId}`)).status).toBe(404);
    expect((await editor.call('GET', `/v1/account/vaults/${device.vaultId}/shares`)).status).toBe(
      403,
    );
    expect((await sharedCall(editor, accepted.json, '/invites', 'POST', {})).status).toBe(403);
    expect(
      (
        await sharedCall(editor, accepted.json, '/devices/recover', 'POST', {
          deviceName: 'bypass',
        })
      ).status,
    ).toBe(403);
    const grant = await editor.call('POST', '/v1/account/entitlements', {
      vaultId: device.vaultId,
      shareId: id,
    });
    await owner.call('DELETE', `/v1/shares/${id}`);
    const req = new ApiClient(h);
    req.token = `${accepted.json['deviceId']}.${accepted.json['token']}`;
    expect(
      (
        await req.call('GET', `/v1/vaults/${device.vaultId}/ops`, undefined, {
          'x-omnory-entitlement': grant.json['token'] as string,
        })
      ).status,
    ).toBe(401);
  });
  it('lets a viewer watch live but never write, and drops them the moment access is revoked', async () => {
    const { owner, device, secured, id } = await setup('owner-live', 'viewer');
    const guest = new ApiClient(h);
    const accepted = await accept(guest, id, secured.proof);
    guest.token = `${accepted.json['deviceId']}.${accepted.json['token']}`;
    const grant = await guest.call('POST', `/v1/shares/${id}/guest`);
    const socket = async (token: string, entitlement: string) => {
      const ws = new WebSocket(`${h.base.replace('http', 'ws')}/v1/vaults/${device.vaultId}/live`);
      const frames: Record<string, unknown>[] = [];
      ws.on('message', (data) => frames.push(JSON.parse(data.toString())));
      const closed = new Promise<number>((resolve) => ws.on('close', resolve));
      await new Promise((resolve) => ws.on('open', resolve));
      ws.send(JSON.stringify({ type: 'auth', token, entitlement }));
      const until = async (match: (f: Record<string, unknown>) => boolean) => {
        for (let i = 0; i < 100; i++) {
          const found = frames.find(match);
          if (found) return found;
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error('timeout');
      };
      await until((f) => f['type'] === 'ready');
      return { ws, frames, closed, until };
    };
    for (const [path, method] of [
      [`/blobs/${hex(702)}/upload`, 'POST'],
      [`/blobs/${hex(702)}/upload/${device.vaultId}/parts/1`, 'PUT'],
      [`/blobs/${hex(702)}/upload/${device.vaultId}/complete`, 'POST'],
    ] as const) {
      const refused = await guest.call(
        method,
        `/v1/vaults/${device.vaultId}${path}`,
        { size: 10 },
        { 'x-omnory-entitlement': grant.json['token'] as string },
      );
      expect([refused.status, refused.json['error']]).toEqual([403, 'share_read_only']);
    }
    const ownerSocket = await socket(
      `${device.deviceId}.${(device as unknown as { secret: string }).secret}`,
      device.entitlement,
    );
    const viewer = await socket(guest.token, grant.json['token'] as string);
    const joined = await ownerSocket.until((f) => f['type'] === 'join');
    expect([joined['role'], joined['user'], joined['name']]).toEqual(['viewer', null, '']);
    viewer.ws.send(JSON.stringify({ type: 'relay', channel: 'doc', ct: 'Zm9yZ2Vk' }));
    viewer.ws.send(JSON.stringify({ type: 'relay', channel: 'presence', ct: 'aGVyZQ==' }));
    await ownerSocket.until((f) => f['channel'] === 'presence');
    expect(ownerSocket.frames.filter((f) => f['channel'] === 'doc')).toEqual([]);
    await owner.call('DELETE', `/v1/shares/${id}`);
    expect([4401, 4403]).toContain(await viewer.closed);
    ownerSocket.ws.close();
  });
  it('allows anonymous password-protected viewing and enforces read-only even on direct API requests', async () => {
    const { secured, id } = await setup('owner-view', 'viewer');
    const guest = new ApiClient(h);
    const accepted = await accept(guest, id, secured.proof);
    expect(accepted.status).toBe(201);
    guest.token = `${accepted.json['deviceId']}.${accepted.json['token']}`;
    const grant = await guest.call('POST', `/v1/shares/${id}/guest`);
    expect(grant.status).toBe(200);
    const headers = { 'x-omnory-entitlement': grant.json['token'] as string };
    const path = `/v1/vaults/${accepted.json['vaultId']}`;
    expect((await guest.call('GET', path + '/ops', undefined, headers)).status).toBe(200);
    expect((await guest.call('POST', path + '/ops', { ops: [] }, headers)).status).toBe(403);
    expect((await guest.call('POST', path + '/blobs/retain', { keys: [] }, headers)).status).toBe(
      403,
    );
    expect(
      (await guest.call('POST', path + '/devices/recover', { deviceName: 'escalate' }, headers))
        .status,
    ).toBe(403);
    h.clock.now += 2 * 86400_000;
    const expired = await guest.call('POST', `/v1/shares/${id}/guest`);
    expect([expired.status, expired.json['error']]).toEqual([403, 'share_revoked']);
  });
  it('tells a collaborator it was revoked only when the share really was, never for an unknown share or the wrong account', async () => {
    const { owner, device, secured, id } = await setup('owner-codes', 'editor');
    const member = new ApiClient(h);
    await member.login('member-codes@example.com');
    const accepted = await accept(member, id, secured.proof);
    expect(accepted.status).toBe(201);
    const stranger = new ApiClient(h);
    await stranger.login('stranger-codes@example.com');
    const ask = (c: ApiClient, shareId: string) =>
      c.call('POST', '/v1/account/entitlements', { vaultId: device.vaultId, shareId });
    expect((await ask(member, id)).status).toBe(200);
    const wrongAccount = await ask(stranger, id);
    expect([wrongAccount.status, wrongAccount.json['error']]).toEqual([403, 'share_access_denied']);
    const unknown = await ask(member, '00000000-0000-4000-8000-000000000000');
    expect(unknown.json['error']).not.toBe('share_revoked');
    const memberId = (await member.call('GET', '/v1/account')).json['id'] as string;
    expect((await owner.call('DELETE', `/v1/shares/${id}/members/${memberId}`)).status).toBe(204);
    const removed = await ask(member, id);
    expect([removed.status, removed.json['error']]).toEqual([403, 'share_revoked']);
    const created = await owner.call('POST', `/v1/account/vaults/${device.vaultId}/shares`, {
      ...secured,
      role: 'editor',
      email: null,
      expiresAt: h.clock.now + 86400_000,
    });
    const other = created.json['id'] as string;
    const joined = new ApiClient(h);
    await joined.login('joined-codes@example.com');
    expect((await accept(joined, other, secured.proof)).status).toBe(201);
    expect((await owner.call('DELETE', `/v1/shares/${other}`)).status).toBe(204);
    const revoked = await ask(joined, other);
    expect([revoked.status, revoked.json['error']]).toEqual([403, 'share_revoked']);
  });
  it('binds direct invitations to verified email and prevents a removed collaborator from rejoining the same invitation', async () => {
    const { owner, secured, id, device } = await setup(
      'owner-email',
      'editor',
      'invited@example.com',
    );
    const outsider = new ApiClient(h);
    await outsider.login('outsider@example.com');
    expect((await accept(outsider, id, secured.proof)).status).toBe(404);
    expect((await outsider.call('POST', `/v1/shares/${id}/challenge`)).status).toBe(404);
    const invited = new ApiClient(h);
    const login = await invited.login('invited@example.com');
    expect((await invited.call('GET', '/v1/account/shared')).json['shares']).toEqual([
      expect.objectContaining({ id }),
    ]);
    expect((await accept(invited, id, secured.proof)).status).toBe(201);
    expect(
      (
        await owner.call(
          'DELETE',
          `/v1/shares/${id}/members/${(login.json['account'] as { id: string }).id}`,
        )
      ).status,
    ).toBe(204);
    expect((await accept(invited, id, secured.proof)).status).toBe(404);
    expect((await outsider.call('DELETE', `/v1/shares/${id}`)).status).toBe(403);
    expect(
      (await owner.call('GET', `/v1/account/vaults/${device.vaultId}/shares`)).headers.get(
        'x-robots-tag',
      ),
    ).toContain('noindex');
  });
  it('counts people, not devices, and keeps each person within their own device limit', async () => {
    const { owner, device, secured, id } = await setup('seat', 'editor');
    const challenge = async (c: ApiClient, share: string) =>
      (await c.call('POST', `/v1/shares/${share}/challenge`)).json;
    const person = async (email: string) => {
      const client = new ApiClient(h);
      await client.login(email);
      return client;
    };
    const paulo = await person('seat-paulo@example.com');
    expect(await challenge(paulo, id)).not.toHaveProperty('joinedVault');
    const first = await accept(paulo, id, secured.proof);
    expect(first.status).toBe(201);
    expect(await challenge(paulo, id)).toMatchObject({ joinedVault: device.vaultId });
    expect(await challenge(new ApiClient(h), id)).not.toHaveProperty('joinedVault');
    expect((await accept(await person('seat-bia@example.com'), id, secured.proof)).status).toBe(
      201,
    );

    const link = await owner.call('POST', `/v1/account/vaults/${device.vaultId}/shares`, {
      ...secured,
      role: 'editor',
      expiresAt: h.clock.now + 86400_000,
    });
    const fresh = link.json['id'] as string;
    const stranger = await person('seat-stranger@example.com');
    expect(await challenge(stranger, fresh)).not.toHaveProperty('joinedVault');
    expect((await accept(stranger, fresh, secured.proof)).json).toMatchObject({
      error: 'people_limit',
      limit: 3,
    });
    expect((await accept(paulo, fresh, 'f'.repeat(64))).status).toBe(403);
    expect((await sharedCall(paulo, first.json, '/ops')).status).toBe(200);

    for (let devices = 2; devices <= 5; devices++) {
      h.clock.now += 60_000;
      expect((await accept(paulo, fresh, secured.proof)).status).toBe(201);
    }
    expect((await sharedCall(paulo, first.json, '/ops')).status).toBe(200);
    h.clock.now += 60_000;
    const sixth = await accept(paulo, fresh, secured.proof);
    expect(sixth.status).toBe(201);
    expect((await sharedCall(paulo, sixth.json, '/ops')).status).toBe(200);
    expect((await device.call('GET', '/ops')).status).toBe(200);
    expect((await accept(stranger, fresh, secured.proof)).json['error']).toBe('people_limit');
  });
});

describe.skipIf(!available)('sharing expiry and device admission', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(() => h?.close());
  it('resumes an existing guest without consuming another device and rejects an expired grant', async () => {
    const owner = new ApiClient(h);
    await owner.login('resume-owner@example.com');
    const device = await newDevice(h, owner);
    const secured = {
      salt: randomBytes(16).toString('base64'),
      proof: randomBytes(32).toString('hex'),
      wrappedKey: randomBytes(73).toString('base64'),
    };
    const created = await owner.call('POST', `/v1/account/vaults/${device.vaultId}/shares`, {
      ...secured,
      role: 'viewer',
      expiresAt: h.clock.now + 60_000,
    });
    const id = created.json['id'];
    const guest = new ApiClient(h);
    const first = await guest.call('POST', `/v1/shares/${id}/accept`, {
      proof: secured.proof,
      deviceName: 'Guest',
    });
    expect(first.status).toBe(201);
    const again = await guest.call('POST', `/v1/shares/${id}/accept`, {
      proof: secured.proof,
      deviceName: 'Guest',
      resume: `${first.json['deviceId']}.${first.json['token']}`,
    });
    expect(again.status).toBe(201);
    expect(again.json['deviceId']).toBe(first.json['deviceId']);
    const extra = () =>
      guest.call('POST', `/v1/shares/${id}/accept`, {
        proof: secured.proof,
        deviceName: 'Extra',
      });
    expect((await extra()).status).toBe(201);
    expect((await extra()).json['error']).toBe('people_limit');
    h.clock.now += 61_000;
    expect(
      (
        await guest.call('POST', `/v1/shares/${id}/accept`, {
          proof: secured.proof,
          deviceName: 'Guest',
        })
      ).status,
    ).toBe(404);
    expect(
      (await guest.call('POST', `/v1/shares/${id}/challenge`)).headers.get('x-robots-tag'),
    ).toContain('noindex');
    const fresh = await owner.call('POST', `/v1/account/vaults/${device.vaultId}/shares`, {
      ...secured,
      role: 'viewer',
      expiresAt: h.clock.now + 60_000,
    });
    expect(
      (
        await guest.call('POST', `/v1/shares/${fresh.json['id']}/accept`, {
          proof: secured.proof,
          deviceName: 'Fresh guest',
        })
      ).status,
    ).toBe(201);
  });
  it('serializes admissions from different links against the owner device quota', async () => {
    const owner = new ApiClient(h);
    await owner.login('quota-owner@example.com');
    const device = await newDevice(h, owner);
    const secured = {
      salt: randomBytes(16).toString('base64'),
      proof: randomBytes(32).toString('hex'),
      wrappedKey: randomBytes(73).toString('base64'),
    };
    const links = await Promise.all(
      [1, 2, 3].map(() =>
        owner.call('POST', `/v1/account/vaults/${device.vaultId}/shares`, {
          ...secured,
          role: 'viewer',
          expiresAt: h.clock.now + 86400_000,
        }),
      ),
    );
    const accepted = await Promise.all(
      links.map((s) =>
        new ApiClient(h).call('POST', `/v1/shares/${s.json['id']}/accept`, {
          proof: secured.proof,
          deviceName: 'Guest',
        }),
      ),
    );
    expect(accepted.map((a) => a.status).sort()).toEqual([201, 201, 402]);
  });
});
