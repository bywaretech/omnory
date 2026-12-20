import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { type BlobStore, collect, UploadRejected } from '../src/infra/blob-store/blob-store.ts';
import { FsBlobStore } from '../src/infra/blob-store/filesystem/filesystem.store.ts';
import { S3BlobStore } from '../src/infra/blob-store/s3/s3.store.ts';

const endpoint = process.env['OMNORY_TEST_S3_ENDPOINT'] ?? 'http://127.0.0.1:58333';
const reachable = await fetch(endpoint, { signal: AbortSignal.timeout(1500) }).then(
  () => true,
  () => {
    if (process.env['CI'] && process.env['OMNORY_TEST_S3_ENDPOINT'])
      throw new Error('S3 required in CI');
    return false;
  },
);
const key = `${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}/${randomBytes(32).toString('hex')}`;

async function roundTrip(store: {
  put: S3BlobStore['put'];
  get: S3BlobStore['get'];
  delete: S3BlobStore['delete'];
}) {
  const data = randomBytes(300_000);
  await store.put(key, Readable.from([data.subarray(0, 1000), data.subarray(1000)]), data.length);
  const object = await store.get(key);
  expect(object?.size).toBe(data.length);
  expect((await collect(object!.body, data.length)).equals(data)).toBe(true);
  await expect(store.put(key, Readable.from([Buffer.alloc(10)]), 11)).rejects.toThrow();
  await store.delete(key);
  expect(await store.get(key)).toBeNull();
  await expect(store.get('../etc/passwd')).rejects.toThrow('invalid object key');
}

async function inParts(store: BlobStore) {
  const first = randomBytes(5 * 1024 * 1024);
  const last = randomBytes(1234);
  const id = await store.createUpload(key);
  const one = await store.putPart(key, id, 1, first);
  const two = await store.putPart(key, id, 2, last);
  await store.completeUpload(key, id, [
    { part: 1, etag: one },
    { part: 2, etag: two },
  ]);
  expect(await store.size(key)).toBe(first.length + last.length);
  const object = await store.get(key);
  expect((await collect(object!.body, object!.size)).equals(Buffer.concat([first, last]))).toBe(
    true,
  );
  const dropped = await store.createUpload(key);
  await store.putPart(key, dropped, 1, last);
  await store.abortUpload(key, dropped);
  await expect(store.putPart(key, dropped, 2, last)).rejects.toBeInstanceOf(UploadRejected);
  await store.delete(key);
  expect(await store.size(key)).toBeNull();
}

describe.skipIf(!reachable)('S3 blob store (SeaweedFS)', () => {
  it('streams objects with SigV4, verifies sizes and deletes them', async () => {
    const store = new S3BlobStore({
      endpoint,
      region: 'us-east-1',
      bucket: 'omnory-test',
      accessKey: process.env['OMNORY_TEST_S3_ACCESS_KEY'] ?? 'omnory',
      secretKey: process.env['OMNORY_TEST_S3_SECRET_KEY'] ?? 'omnory-dev-secret',
    });
    await store.ensureBucket();
    await roundTrip(store);
  });

  it('assembles and aborts multipart uploads', async () => {
    const store = new S3BlobStore({
      endpoint,
      region: 'us-east-1',
      bucket: 'omnory-test',
      accessKey: process.env['OMNORY_TEST_S3_ACCESS_KEY'] ?? 'omnory',
      secretKey: process.env['OMNORY_TEST_S3_SECRET_KEY'] ?? 'omnory-dev-secret',
    });
    await store.ensureBucket();
    await inParts(store);
  });

  it('rejects wrong credentials', async () => {
    const store = new S3BlobStore({
      endpoint,
      region: 'us-east-1',
      bucket: 'omnory-test',
      accessKey: 'omnory',
      secretKey: 'wrong',
    });
    await expect(store.get(key)).rejects.toThrow(/s3 403/);
  });
});

describe('filesystem blob store', () => {
  it('writes atomically and verifies sizes', async () => {
    const { mkdtemp } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    await roundTrip(new FsBlobStore(await mkdtemp(`${tmpdir()}/omnory-blobs-`)));
  });

  it('assembles uploads in parts on disk', async () => {
    const { mkdtemp } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    await inParts(new FsBlobStore(await mkdtemp(`${tmpdir()}/omnory-parts-`)));
  });
});
