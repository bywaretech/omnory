import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { assertObjectKey, type BlobStore, collect, UploadRejected } from '../blob-store.ts';

const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');

export class MemoryBlobStore implements BlobStore {
  readonly objects = new Map<string, Buffer>();
  readonly uploads = new Map<string, { key: string; parts: Map<number, Buffer> }>();

  async put(key: string, body: Readable, size: number) {
    assertObjectKey(key);
    this.objects.set(key, await collect(body, size));
  }

  async get(key: string) {
    assertObjectKey(key);
    const data = this.objects.get(key);
    return data ? { body: Readable.from([data]), size: data.length } : null;
  }

  async delete(key: string) {
    assertObjectKey(key);
    this.objects.delete(key);
  }

  async size(key: string) {
    assertObjectKey(key);
    return this.objects.get(key)?.length ?? null;
  }

  async createUpload(key: string) {
    assertObjectKey(key);
    const id = randomUUID();
    this.uploads.set(id, { key, parts: new Map() });
    return id;
  }

  async putPart(key: string, uploadId: string, part: number, data: Buffer) {
    const upload = this.uploads.get(uploadId);
    if (upload?.key !== key) throw new UploadRejected();
    upload.parts.set(part, Buffer.from(data));
    return digest(data);
  }

  async completeUpload(
    key: string,
    uploadId: string,
    parts: readonly { part: number; etag: string }[],
  ) {
    const upload = this.uploads.get(uploadId);
    if (upload?.key !== key) throw new UploadRejected();
    const chunks = parts.map(({ part, etag }) => {
      const data = upload.parts.get(part);
      if (!data || digest(data) !== etag) throw new UploadRejected();
      return data;
    });
    this.objects.set(key, Buffer.concat(chunks));
    this.uploads.delete(uploadId);
  }

  async abortUpload(_key: string, uploadId: string) {
    this.uploads.delete(uploadId);
  }
}
