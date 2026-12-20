import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { assertObjectKey, type BlobStore, SizeGuard, UploadRejected } from '../blob-store.ts';

const UPLOAD_ID = /^[0-9a-f-]{36}$/;
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');

export class FsBlobStore implements BlobStore {
  constructor(private readonly root: string) {}

  private path(key: string) {
    assertObjectKey(key);
    return join(this.root, key);
  }

  async put(key: string, body: Readable, size: number) {
    const target = this.path(key);
    await mkdir(dirname(target), { recursive: true });
    const temp = `${target}.${randomUUID()}.part`;
    try {
      await pipeline(body, new SizeGuard(size), createWriteStream(temp, { flags: 'wx' }));
      await rename(temp, target);
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
  }

  async get(key: string) {
    const target = this.path(key);
    try {
      const info = await stat(target);
      return { body: createReadStream(target), size: info.size };
    } catch {
      return null;
    }
  }

  async delete(key: string) {
    const target = this.path(key);
    await rm(target, { force: true });
    const names = await readdir(dirname(target)).catch(() => []);
    for (const name of names)
      if (name.startsWith(`${basename(target)}.`) && name.endsWith('.upload'))
        await rm(join(dirname(target), name), { recursive: true, force: true });
  }

  async size(key: string) {
    try {
      return (await stat(this.path(key))).size;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  private uploadDir(key: string, uploadId: string) {
    if (!UPLOAD_ID.test(uploadId)) throw new UploadRejected();
    return `${this.path(key)}.${uploadId}.upload`;
  }

  async createUpload(key: string) {
    const id = randomUUID();
    await mkdir(this.uploadDir(key, id), { recursive: true });
    return id;
  }

  async putPart(key: string, uploadId: string, part: number, data: Buffer) {
    const dir = this.uploadDir(key, uploadId);
    const temp = join(dir, `${part}.${randomUUID()}.tmp`);
    try {
      await writeFile(temp, data, { flag: 'wx' });
      await rename(temp, join(dir, String(part)));
    } catch (error) {
      await rm(temp, { force: true });
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new UploadRejected();
      throw error;
    }
    return digest(data);
  }

  async completeUpload(
    key: string,
    uploadId: string,
    parts: readonly { part: number; etag: string }[],
  ) {
    const dir = this.uploadDir(key, uploadId);
    const target = this.path(key);
    const temp = `${target}.${randomUUID()}.part`;
    const file = await open(temp, 'wx');
    try {
      for (const { part, etag } of parts) {
        const data = await readFile(join(dir, String(part))).catch(() => null);
        if (!data || digest(data) !== etag) throw new UploadRejected();
        await file.write(data);
      }
      await file.sync();
      await file.close();
      await rename(temp, target);
    } catch (error) {
      await file.close().catch(() => undefined);
      await rm(temp, { force: true });
      throw error;
    }
    await rm(dir, { recursive: true, force: true });
  }

  async abortUpload(key: string, uploadId: string) {
    await rm(this.uploadDir(key, uploadId), { recursive: true, force: true });
  }
}
