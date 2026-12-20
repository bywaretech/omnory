import { PassThrough, type Readable } from 'node:stream';

export interface BlobStore {
  put(key: string, body: Readable, size: number): Promise<void>;
  get(key: string): Promise<{ body: Readable; size: number } | null>;
  delete(key: string): Promise<void>;
  size(key: string): Promise<number | null>;
  createUpload(key: string): Promise<string>;
  /** Returns an opaque tag that ties the stored bytes to this upload of the part. */
  putPart(key: string, uploadId: string, part: number, data: Buffer): Promise<string>;
  completeUpload(
    key: string,
    uploadId: string,
    parts: readonly { part: number; etag: string }[],
  ): Promise<void>;
  abortUpload(key: string, uploadId: string): Promise<void>;
}

export class UploadRejected extends Error {
  constructor() {
    super('upload rejected');
    this.name = 'UploadRejected';
  }
}

const OBJECT_KEY = /^[0-9a-f-]{36}\/[0-9a-f]{64}$/;

export function assertObjectKey(key: string): void {
  if (!OBJECT_KEY.test(key)) throw new Error('invalid object key');
}

export async function collect(body: Readable, size: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of body) {
    total += (chunk as Buffer).length;
    if (total > size) throw new Error('size mismatch');
    chunks.push(chunk as Buffer);
  }
  if (total !== size) throw new Error('size mismatch');
  return Buffer.concat(chunks);
}

export class SizeGuard extends PassThrough {
  private bytes = 0;

  constructor(private readonly expected: number) {
    super();
  }

  override _transform(
    chunk: Buffer,
    _enc: BufferEncoding,
    done: (error?: Error | null, data?: Buffer) => void,
  ) {
    this.bytes += chunk.length;
    if (this.bytes > this.expected) return done(new Error('size mismatch'));
    done(null, chunk);
  }

  override _flush(done: (error?: Error | null) => void) {
    done(this.bytes === this.expected ? null : new Error('size mismatch'));
  }
}
