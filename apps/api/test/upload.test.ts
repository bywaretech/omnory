import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ApiClient,
  databaseAvailable,
  DeviceClient,
  type Harness,
  hex,
  newDevice,
  startHarness,
} from './harness.ts';

// Loaded by path: the browser transport is typed for the DOM, which the API project does not include.
const APP_TRANSPORT = '../../../packages/sync/src/transport.ts';
interface AppTransport {
  putBlob(key: string, bytes: Uint8Array, check?: () => void): Promise<void>;
  getBlob(key: string): Promise<Uint8Array | null>;
}
const { HttpSyncTransport } = (await import(APP_TRANSPORT)) as {
  HttpSyncTransport: new (...args: unknown[]) => AppTransport;
};
const available = await databaseAvailable();
const MiB = 1024 * 1024;
const MINUTE = 60_000;
const PLANS = JSON.stringify([
  {
    id: 'free',
    name: 'Free',
    limits: { storageBytes: 3000, devices: 3, fileBytes: 2000, retentionDays: 2 },
  },
]);

const sha = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const secretOf = (d: DeviceClient) => (d as unknown as { secret: string }).secret;

async function download(h: Harness, d: DeviceClient, key: string) {
  const response = await fetch(`${h.base}/v1/vaults/${d.vaultId}/blobs/${key}`, {
    headers: {
      authorization: `Bearer ${d.deviceId}.${secretOf(d)}`,
      'x-omnory-entitlement': d.entitlement,
    },
  });
  return response.ok ? Buffer.from(await response.arrayBuffer()) : response.status;
}

async function owner(h: Harness, email: string) {
  const account = new ApiClient(h);
  await account.login(email);
  return { account, device: await newDevice(h, account) };
}

describe.skipIf(!available)('attachments sent in parts', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ OMNORY_PLANS_JSON: PLANS }, { uploadPartBytes: 400 });
  });
  afterAll(() => h?.close());

  const data = Buffer.from(randomBytes(1000));
  const chunks = [data.subarray(0, 400), data.subarray(400, 800), data.subarray(800)];
  const hashes = chunks.map(sha);

  const begin = (d: DeviceClient, key: string, size = data.length) =>
    d.call('POST', `/blobs/${key}/upload`, { size });
  const part = (
    d: DeviceClient,
    key: string,
    id: unknown,
    n: number,
    body: Uint8Array,
    hash = sha(body),
  ) =>
    d.call('PUT', `/blobs/${key}/upload/${id}/parts/${n}`, body, {
      'content-type': 'application/octet-stream',
      'x-omnory-part-sha256': hash,
    });
  const complete = (d: DeviceClient, key: string, id: unknown, parts = hashes) =>
    d.call('POST', `/blobs/${key}/upload/${id}/complete`, { parts });
  const used = async (d: DeviceClient) => (await d.call('GET', '/usage')).json['usedBytes'];

  async function send(d: DeviceClient, key: string) {
    const id = (await begin(d, key)).json['uploadId'];
    for (const [i, chunk] of chunks.entries()) await part(d, key, id, i + 1, chunk);
    return { id, result: await complete(d, key, id) };
  }

  async function secondDevice(account: ApiClient, first: DeviceClient) {
    const invite = (await first.call('POST', '/invites')).json;
    const joined = await new ApiClient(h).call(
      'POST',
      `/v1/vaults/${first.vaultId}/devices`,
      { inviteId: invite['inviteId'], secret: invite['secret'], deviceName: 'Phone' },
      { 'x-omnory-entitlement': first.entitlement },
    );
    const phone = new DeviceClient(
      h,
      account,
      first.vaultId,
      joined.json['deviceId'] as string,
      joined.json['token'] as string,
    );
    phone.entitlement = first.entitlement;
    return phone;
  }

  it('assembles the parts byte for byte and stays unreadable until completion', async () => {
    const { device } = await owner(h, 'parts@example.com');
    const key = hex(1);
    const started = (await begin(device, key)).json;
    expect(started).toMatchObject({ done: false, partSize: 400, parts: [] });
    const id = started['uploadId'];
    for (const n of [3, 1, 2])
      expect((await part(device, key, id, n, chunks[n - 1]!)).status).toBe(204);
    expect(await download(h, device, key)).toBe(404);
    expect((await complete(device, key, id)).status).toBe(204);
    expect(await download(h, device, key)).toEqual(data);
    expect(await used(device)).toBe(1000);
    expect((await complete(device, key, id)).status).toBe(204);
    expect((await begin(device, key)).json).toEqual({ done: true });
    expect(await used(device)).toBe(1000);
  });

  it('refuses damaged, misplaced and mixed parts', async () => {
    const { device } = await owner(h, 'damaged@example.com');
    const key = hex(2);
    const id = (await begin(device, key)).json['uploadId'];
    const damaged = Buffer.from(chunks[0]!);
    damaged[10]! ^= 1;
    expect((await part(device, key, id, 1, damaged, hashes[0])).json['error']).toBe(
      'part_checksum_mismatch',
    );
    expect((await part(device, key, id, 1, chunks[2]!)).json['error']).toBe('upload_size_mismatch');
    expect((await part(device, key, id, 4, chunks[0]!)).json['error']).toBe('invalid_part');
    await part(device, key, id, 1, chunks[0]!);
    expect((await part(device, key, id, 2, randomBytes(400))).status).toBe(204);
    const swapped = await part(device, key, id, 2, chunks[1]!);
    expect([swapped.status, swapped.json['error']]).toEqual([409, 'part_conflict']);
    const early = await complete(device, key, id);
    expect(early.json).toMatchObject({ error: 'upload_incomplete', missing: [2, 3] });
    expect((await complete(device, key, id, hashes.slice(0, 2))).json['error']).toBe(
      'invalid_parts',
    );
    expect(await download(h, device, key)).toBe(404);
    await part(device, key, id, 3, chunks[2]!);
    expect((await complete(device, key, id)).json).toMatchObject({
      error: 'upload_incomplete',
      missing: [2],
    });
    const fresh = (
      await device.call('POST', `/blobs/${key}/upload`, { size: data.length, restart: true })
    ).json;
    expect(fresh['uploadId']).not.toBe(id);
    expect(fresh['parts']).toEqual([]);
    for (const [i, chunk] of chunks.entries())
      await part(device, key, fresh['uploadId'], i + 1, chunk);
    expect((await complete(device, key, fresh['uploadId'])).status).toBe(204);
    expect(await download(h, device, key)).toEqual(data);
    expect(await used(device)).toBe(1000);
  });

  it('keeps one version of a part when two writes of it race', async () => {
    const { device } = await owner(h, 'race@example.com');
    const key = hex(11);
    const id = (await begin(device, key)).json['uploadId'];
    const other = randomBytes(400);
    const results = await Promise.all([
      part(device, key, id, 1, chunks[0]!),
      part(device, key, id, 1, other),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([204, 409]);
    await part(device, key, id, 2, chunks[1]!);
    await part(device, key, id, 3, chunks[2]!);
    const winner = results[0]!.status === 204 ? chunks[0]! : other;
    const declared = [sha(winner), hashes[1]!, hashes[2]!];
    expect((await complete(device, key, id, declared)).status).toBe(204);
    expect(await download(h, device, key)).toEqual(Buffer.concat([winner, chunks[1]!, chunks[2]!]));
  });

  it('resumes for the same device and hands over only after the upload goes quiet', async () => {
    const { account, device } = await owner(h, 'resume@example.com');
    const phone = await secondDevice(account, device);
    const key = hex(3);
    const id = (await begin(device, key)).json['uploadId'];
    await part(device, key, id, 1, chunks[0]!);
    expect((await begin(device, key)).json).toMatchObject({
      uploadId: id,
      parts: [{ part: 1, sha256: hashes[0], stored: true }],
    });
    expect((await begin(phone, key)).json['error']).toBe('upload_in_progress');
    expect((await part(phone, key, id, 2, chunks[1]!)).status).toBe(404);
    h.clock.now += 6 * MINUTE;
    await device.refresh();
    phone.entitlement = device.entitlement;
    const taken = (await begin(phone, key)).json;
    expect(taken).toMatchObject({ done: false, parts: [] });
    expect(taken['uploadId']).not.toBe(id);
    expect((await part(device, key, id, 2, chunks[1]!)).status).toBe(404);
    expect(await used(device)).toBe(1000);
    for (const [i, chunk] of chunks.entries())
      await part(phone, key, taken['uploadId'], i + 1, chunk);
    expect((await complete(phone, key, taken['uploadId'])).status).toBe(204);
    expect(await download(h, device, key)).toEqual(data);
  });

  it('reserves quota, releases it when abandoned and never sweeps an upload still moving', async () => {
    const { device } = await owner(h, 'quota@example.com');
    expect((await begin(device, hex(4), 5000)).json['error']).toBe('file_too_large');
    expect((await begin(device, hex(4), 0)).status).toBe(400);
    await begin(device, hex(4), 2000);
    expect((await begin(device, hex(5), 1500)).json['error']).toBe('quota_exceeded');
    expect(await used(device)).toBe(2000);
    const id = (await begin(device, hex(6))).json['uploadId'];
    for (let i = 0; i < 3; i++) {
      h.clock.now += 40 * MINUTE;
      await device.refresh();
      expect((await part(device, hex(6), id, i + 1, chunks[i]!)).status).toBe(204);
      await h.container.services.maintenance.sweep(h.clock.now);
    }
    expect((await complete(device, hex(6), id)).status).toBe(204);
    expect(await used(device)).toBe(1000);
    h.clock.now += 61 * MINUTE;
    await device.refresh();
    await begin(device, hex(7));
    const open = h.blobs.uploads.size;
    h.clock.now += 61 * MINUTE;
    await device.refresh();
    await h.container.services.maintenance.sweep(h.clock.now);
    expect(h.blobs.uploads.size).toBe(open - 1);
    expect(await used(device)).toBe(1000);
  });

  it('keeps a file uploaded again after a deletion that was still queued', async () => {
    const { device } = await owner(h, 'requeue@example.com');
    for (const [key, upload] of [
      [hex(8), () => send(device, hex(8))],
      [
        hex(9),
        () =>
          device.call('PUT', `/blobs/${hex(9)}`, data, {
            'content-type': 'application/octet-stream',
          }),
      ],
    ] as const) {
      await upload();
      expect((await device.call('DELETE', `/blobs/${key}`)).status).toBe(204);
      await upload();
      await h.container.services.maintenance.sweep(h.clock.now);
      expect(await download(h, device, key)).toEqual(data);
    }
  });

  it('lets only one completion assemble the file at a time', async () => {
    const { device } = await owner(h, 'twice@example.com');
    const key = hex(12);
    const id = (await begin(device, key)).json['uploadId'];
    for (const [i, chunk] of chunks.entries()) await part(device, key, id, i + 1, chunk);
    const assemble = h.blobs.completeUpload.bind(h.blobs);
    let release!: () => void;
    let started!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const running = new Promise<void>((resolve) => (started = resolve));
    h.blobs.completeUpload = async (...args) => {
      started();
      await gate;
      await assemble(...args);
    };
    try {
      const first = complete(device, key, id);
      await running;
      expect((await complete(device, key, id)).json['error']).toBe('upload_completing');
      release();
      expect((await first).status).toBe(204);
    } finally {
      h.blobs.completeUpload = assemble;
    }
    expect((await complete(device, key, id)).status).toBe(204);
    expect(await download(h, device, key)).toEqual(data);
  });

  it('starts over when the store loses the upload and accepts one it assembled before failing', async () => {
    const { device } = await owner(h, 'store@example.com');
    const key = hex(10);
    const id = (await begin(device, key)).json['uploadId'];
    await part(device, key, id, 1, chunks[0]!);
    h.blobs.uploads.clear();
    expect((await part(device, key, id, 2, chunks[1]!)).status).toBe(404);
    expect(await used(device)).toBe(0);

    const again = (await begin(device, key)).json['uploadId'];
    for (const [i, chunk] of chunks.entries()) await part(device, key, again, i + 1, chunk);
    const assemble = h.blobs.completeUpload.bind(h.blobs);
    h.blobs.completeUpload = async (...args) => {
      await assemble(...args);
      throw new Error('connection reset');
    };
    try {
      expect((await complete(device, key, again)).status).toBe(204);
    } finally {
      h.blobs.completeUpload = assemble;
    }
    expect(await download(h, device, key)).toEqual(data);
  });
});

describe.skipIf(!available)('app transport sending large attachments', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({}, { uploadPartBytes: 2 * MiB });
  });
  afterAll(() => h?.close());

  function transport(d: DeviceClient, fetcher: typeof fetch) {
    return new HttpSyncTransport(
      h.base,
      d.vaultId,
      d.deviceId,
      secretOf(d),
      { get: async () => d.entitlement },
      fetcher,
      async () => undefined,
    );
  }

  const parts: number[] = [];
  const watching =
    (fail: (part: number) => 'throw' | 'lose' | undefined): typeof fetch =>
    async (input, init) => {
      const part = Number(/\/parts\/(\d+)$/.exec(String(input))?.[1] ?? 0);
      const mode = part ? fail(part) : undefined;
      if (mode === 'throw') throw new TypeError('offline');
      const response = await fetch(input, init);
      if (part) parts.push(part);
      if (mode === 'lose') throw new TypeError('answer lost');
      return response;
    };

  it('retries a lost part, resumes after going offline and delivers identical bytes', async () => {
    const { device } = await owner(h, 'transport@example.com');
    const bytes = new Uint8Array(randomBytes(7 * MiB + 123));
    const key = hex(20);
    let offline = true;
    let lost = false;
    const client = transport(
      device,
      watching((part) => {
        if (part === 2 && !lost) {
          lost = true;
          return 'lose';
        }
        return part === 3 && offline ? 'throw' : undefined;
      }),
    );
    await expect(client.putBlob(key, bytes)).rejects.toMatchObject({ code: 'network_error' });
    expect(parts).toEqual([1, 2, 2]);
    expect(await client.getBlob(key)).toBeNull();
    offline = false;
    parts.length = 0;
    await client.putBlob(key, bytes);
    expect(parts).toEqual([3, 4]);
    expect(sha((await client.getBlob(key))!)).toBe(sha(bytes));
  });

  it('replaces parts left by a different encryption of the same file', async () => {
    const { device } = await owner(h, 'reseal@example.com');
    const first = new Uint8Array(randomBytes(6 * MiB));
    const second = new Uint8Array(randomBytes(6 * MiB));
    const key = hex(21);
    await expect(
      transport(
        device,
        watching((part) => (part === 3 ? 'throw' : undefined)),
      ).putBlob(key, first),
    ).rejects.toThrow();
    parts.length = 0;
    const client = transport(
      device,
      watching(() => undefined),
    );
    await client.putBlob(key, second);
    expect(parts).toEqual([1, 2, 3]);
    expect(sha((await client.getBlob(key))!)).toBe(sha(second));
  });

  it('stops as soon as sync is stopped', async () => {
    const { device } = await owner(h, 'stop@example.com');
    parts.length = 0;
    const client = transport(
      device,
      watching(() => undefined),
    );
    await expect(
      client.putBlob(hex(22), new Uint8Array(6 * MiB), () => {
        if (parts.length > 0) throw new Error('sync stopped');
      }),
    ).rejects.toThrow('sync stopped');
    expect(parts).toEqual([1]);
  });
});
