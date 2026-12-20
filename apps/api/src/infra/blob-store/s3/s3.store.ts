import { createHash, createHmac } from 'node:crypto';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { Readable } from 'node:stream';
import { assertObjectKey, type BlobStore, SizeGuard, UploadRejected } from '../blob-store.ts';

interface S3Options {
  endpoint: string;
  region: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
}

const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const hmac = (key: Buffer | string, data: string) =>
  createHmac('sha256', key).update(data).digest();
const UNSIGNED = 'UNSIGNED-PAYLOAD';
const REJECTED = new Set(['NoSuchUpload', 'InvalidPart', 'InvalidPartOrder', 'EntityTooSmall']);

const encode = (value: string) =>
  encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
const queryString = (query: Record<string, string>) =>
  Object.keys(query)
    .sort()
    .map((name) => `${encode(name)}=${encode(query[name]!)}`)
    .join('&');
const xml = (text: string, tag: string) => new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(text)?.[1];
const escapeXml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

async function readText(response: IncomingMessage): Promise<string> {
  return (await collectAll(response)).toString('utf8');
}

async function collectAll(response: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of response) {
    total += (chunk as Buffer).length;
    if (total > 1024 * 1024) throw new Error('s3 response too large');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

export class S3BlobStore implements BlobStore {
  private readonly base: URL;

  constructor(private readonly options: S3Options) {
    this.base = new URL(options.endpoint);
    if (!/^https?:$/.test(this.base.protocol)) throw new Error('S3 endpoint must be http(s)');
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(options.bucket))
      throw new Error('invalid bucket');
  }

  private signedHeaders(
    method: string,
    path: string,
    payload: string,
    extra: Record<string, string>,
    query: string,
  ) {
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const day = amzDate.slice(0, 8);
    const headers: Record<string, string> = {
      host: this.base.host,
      'x-amz-content-sha256': payload,
      'x-amz-date': amzDate,
      ...extra,
    };
    const names = Object.keys(headers)
      .map((n) => n.toLowerCase())
      .sort();
    const canonical = [
      method,
      path,
      query,
      names.map((n) => `${n}:${String(headers[n]).trim()}\n`).join(''),
      names.join(';'),
      payload,
    ].join('\n');
    const scope = `${day}/${this.options.region}/s3/aws4_request`;
    const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, hash(canonical)].join('\n');
    let key: Buffer = hmac(`AWS4${this.options.secretKey}`, day);
    for (const part of [this.options.region, 's3', 'aws4_request']) key = hmac(key, part);
    const signature = createHmac('sha256', key).update(toSign).digest('hex');
    headers['authorization'] =
      `AWS4-HMAC-SHA256 Credential=${this.options.accessKey}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`;
    return headers;
  }

  private send(
    method: string,
    key: string | null,
    body: Readable | Buffer | null,
    extra: Record<string, string> = {},
    payload = UNSIGNED,
    params: Record<string, string> = {},
  ): Promise<IncomingMessage> {
    const prefix = this.base.pathname.replace(/\/$/, '');
    const path = `${prefix}/${this.options.bucket}${key ? `/${key}` : ''}`;
    const query = queryString(params);
    const headers = this.signedHeaders(method, path, payload, extra, query);
    const request = this.base.protocol === 'https:' ? httpsRequest : httpRequest;
    return new Promise((resolve, reject) => {
      const req = request(
        {
          method,
          host: this.base.hostname,
          port: this.base.port || undefined,
          path: query ? `${path}?${query}` : path,
          headers,
          timeout: 60_000,
        },
        resolve,
      );
      req.on('timeout', () => req.destroy(new Error('s3 timeout')));
      req.on('error', reject);
      if (body instanceof Readable) body.on('error', (e) => req.destroy(e)).pipe(req);
      else req.end(body ?? undefined);
    });
  }

  private async expect(response: IncomingMessage, ok: number[]): Promise<void> {
    if (ok.includes(response.statusCode ?? 0)) {
      response.resume();
      return;
    }
    const text = await readText(response).catch(() => '');
    const code = xml(text, 'Code') ?? 'error';
    if (REJECTED.has(code)) throw new UploadRejected();
    throw new Error(`s3 ${response.statusCode}: ${code.slice(0, 80)}`);
  }

  async ensureBucket(): Promise<void> {
    const found = await this.send('HEAD', null, null, {}, hash(''));
    found.resume();
    if (found.statusCode === 200) return;
    const response = await this.send('PUT', null, Buffer.alloc(0), {}, hash(''));
    if (response.statusCode === 409) return void response.resume();
    await this.expect(response, [200]);
  }

  async put(key: string, body: Readable, size: number) {
    assertObjectKey(key);
    const counted = new SizeGuard(size);
    body.on('error', (e) => counted.destroy(e)).pipe(counted);
    const response = await this.send('PUT', key, counted, {
      'content-length': String(size),
      'content-type': 'application/octet-stream',
    });
    await this.expect(response, [200]);
  }

  async get(key: string) {
    assertObjectKey(key);
    const response = await this.send('GET', key, null);
    if (response.statusCode === 404) {
      response.resume();
      return null;
    }
    if (response.statusCode !== 200) await this.expect(response, [200]);
    return { body: response as Readable, size: Number(response.headers['content-length'] ?? 0) };
  }

  async delete(key: string) {
    assertObjectKey(key);
    await this.expect(await this.send('DELETE', key, null), [204, 200, 404]);
  }

  async size(key: string) {
    assertObjectKey(key);
    const response = await this.send('HEAD', key, null, {}, hash(''));
    response.resume();
    if (response.statusCode === 404) return null;
    if (response.statusCode !== 200) throw new Error(`s3 ${response.statusCode}: head`);
    return Number(response.headers['content-length'] ?? 0);
  }

  async createUpload(key: string) {
    assertObjectKey(key);
    const response = await this.send(
      'POST',
      key,
      Buffer.alloc(0),
      { 'content-type': 'application/octet-stream', 'content-length': '0' },
      hash(''),
      { uploads: '' },
    );
    if (response.statusCode !== 200) await this.expect(response, [200]);
    const id = xml(await readText(response), 'UploadId');
    if (!id) throw new Error('s3 upload id missing');
    return id;
  }

  async putPart(key: string, uploadId: string, part: number, data: Buffer) {
    assertObjectKey(key);
    const response = await this.send(
      'PUT',
      key,
      data,
      { 'content-length': String(data.length) },
      hash(data),
      { partNumber: String(part), uploadId },
    );
    const etag = response.headers.etag;
    await this.expect(response, [200]);
    if (!etag) throw new Error('s3 etag missing');
    return etag;
  }

  async completeUpload(
    key: string,
    uploadId: string,
    parts: readonly { part: number; etag: string }[],
  ) {
    assertObjectKey(key);
    const body = Buffer.from(
      `<CompleteMultipartUpload>${parts
        .map(
          ({ part, etag }) =>
            `<Part><PartNumber>${part}</PartNumber><ETag>${escapeXml(etag)}</ETag></Part>`,
        )
        .join('')}</CompleteMultipartUpload>`,
    );
    const response = await this.send(
      'POST',
      key,
      body,
      { 'content-type': 'application/xml', 'content-length': String(body.length) },
      hash(body),
      { uploadId },
    );
    if (response.statusCode !== 200) return this.expect(response, [200]);
    // S3 may answer 200 and report the failure inside the body.
    const text = await readText(response);
    if (!text.includes('<Error>')) return;
    const code = xml(text, 'Code') ?? 'error';
    if (REJECTED.has(code)) throw new UploadRejected();
    throw new Error(`s3 complete: ${code.slice(0, 80)}`);
  }

  async abortUpload(key: string, uploadId: string) {
    assertObjectKey(key);
    const response = await this.send('DELETE', key, null, {}, UNSIGNED, { uploadId });
    await this.expect(response, [204, 200, 404]);
  }
}
