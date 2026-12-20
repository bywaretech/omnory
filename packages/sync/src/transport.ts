import {
  ApiError,
  defaultFetcher,
  type Fetcher,
  joinUrl,
  request,
  requestJson,
} from '@omnory/api-client';
import { sha256Hex } from '@omnory/crypto';

/** Larger payloads are sent in parts, so no single request is big or long lived. */
export const SINGLE_UPLOAD_BYTES = 5 * 1024 * 1024;
const BODY_TIMEOUT = 120_000;
const DOWNLOAD_TIMEOUT = 15 * 60_000;
const RETRY_DELAYS = [500, 2_000, 5_000];

interface Upload {
  done?: boolean;
  uploadId: string;
  partSize: number;
  parts: { part: number; sha256: string; stored: boolean }[];
}

const transient = (error: unknown) =>
  error instanceof ApiError && (error.status === 0 || error.status === 429 || error.status >= 500);
const restartable = (error: unknown) =>
  error instanceof ApiError &&
  (error.code === 'upload_incomplete' ||
    error.code === 'upload_not_found' ||
    error.code === 'upload_expired' ||
    error.code === 'part_checksum_mismatch' ||
    error.code === 'part_conflict');

export interface RemoteOp {
  seq: number;
  key: string;
  ct: string;
}

export interface SyncTransport {
  push(ops: readonly { key: string; ct: string; base?: number }[]): Promise<number>;
  pull(since: number): Promise<{ ops: RemoteOp[]; more: boolean; cursor: number }>;
  /** `check` throws to abandon a long upload, for instance when sync is stopped. */
  putBlob(key: string, bytes: Uint8Array, check?: () => void): Promise<void>;
  getBlob(key: string): Promise<Uint8Array | null>;
  retain(keys: readonly string[]): Promise<void>;
  verify?(keys: readonly string[]): Promise<string[]>;
}

export interface DeviceInfo {
  id: string;
  name: string;
  createdAt: number;
  lastSeen: number;
  revoked: boolean;
}

export interface VaultUsage {
  plan: string;
  limits: {
    storageBytes: number;
    devices: number;
    people?: number;
    fileBytes: number;
    retentionDays: number;
  };
  usedBytes: number;
  devices: number;
  people?: number;
}

export interface EntitlementSource {
  get(force?: boolean): Promise<string>;
}

export const ENTITLEMENT_HEADER = 'x-omnory-entitlement';

export class HttpSyncTransport implements SyncTransport {
  constructor(
    private readonly baseUrl: string,
    private readonly vaultId: string,
    private readonly deviceId: string,
    private readonly token: string,
    private readonly entitlements: EntitlementSource,
    private readonly fetcher: Fetcher = defaultFetcher,
    private readonly wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
  ) {}

  private url(path: string): string {
    return joinUrl(this.baseUrl, `/v1/vaults/${this.vaultId}${path}`);
  }

  private async send(
    path: string,
    init: {
      method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
      json?: unknown;
      body?: BodyInit;
      headers?: Record<string, string>;
      timeoutMs?: number;
    } = {},
    allowMissing = false,
  ): Promise<Response | null> {
    const attempt = async (force: boolean) =>
      request(this.fetcher, this.url(path), {
        ...init,
        token: `${this.deviceId}.${this.token}`,
        headers: { ...init.headers, [ENTITLEMENT_HEADER]: await this.entitlements.get(force) },
        timeoutMs: init.timeoutMs ?? (init.body ? BODY_TIMEOUT : 20_000),
      });
    try {
      try {
        return await attempt(false);
      } catch (error) {
        if (error instanceof ApiError && error.code === 'entitlement_required')
          return await attempt(true);
        throw error;
      }
    } catch (error) {
      if (allowMissing && error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  }

  async push(ops: readonly { key: string; ct: string; base?: number }[]): Promise<number> {
    const response = await this.send('/ops', { method: 'POST', json: { ops } });
    return ((await response!.json()) as { cursor: number }).cursor;
  }

  async pull(since: number): Promise<{ ops: RemoteOp[]; more: boolean; cursor: number }> {
    return (await (await this.send(`/ops?since=${since}&limit=500`))!.json()) as {
      ops: RemoteOp[];
      more: boolean;
      cursor: number;
    };
  }

  async putBlob(key: string, bytes: Uint8Array, check: () => void = () => {}): Promise<void> {
    if (bytes.byteLength <= SINGLE_UPLOAD_BYTES) return this.putWhole(key, bytes);
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.putInParts(key, bytes, check);
      } catch (error) {
        // A server without multipart support.
        if (error instanceof ApiError && error.status === 404 && error.code === 'not_found')
          return this.putWhole(key, bytes);
        if (attempt >= 2 || !restartable(error)) throw error;
      }
    }
  }

  private async putWhole(key: string, bytes: Uint8Array): Promise<void> {
    await this.send(`/blobs/${key}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/octet-stream' },
      body: bytes as BodyInit,
    });
  }

  private async putInParts(key: string, bytes: Uint8Array, check: () => void): Promise<void> {
    const base = `/blobs/${key}/upload`;
    const begin = (restart: boolean) =>
      this.retrying(check, async () => {
        const response = await this.send(base, {
          method: 'POST',
          json: { size: bytes.byteLength, restart },
        });
        return (await response!.json()) as Upload;
      });
    let upload = await begin(false);
    if (upload.done) return;
    const size = upload.partSize;
    if (!Number.isSafeInteger(size) || size <= 0) throw new ApiError(502, 'server_unavailable');
    const chunks: { data: Uint8Array; hash: string }[] = [];
    for (let offset = 0; offset < bytes.byteLength; offset += size) {
      check();
      const data = bytes.subarray(offset, offset + size);
      chunks.push({ data, hash: await sha256Hex(data) });
    }
    // Parts from another encryption of this file cannot be reused.
    if (upload.parts.some((p) => p.sha256 !== chunks[p.part - 1]?.hash)) {
      upload = await begin(true);
      if (upload.done) return;
    }
    const stored = new Set(upload.parts.filter((p) => p.stored).map((p) => p.part));
    for (const [index, { data, hash }] of chunks.entries()) {
      const part = index + 1;
      if (stored.has(part)) continue;
      await this.retrying(check, () =>
        this.send(`${base}/${upload.uploadId}/parts/${part}`, {
          method: 'PUT',
          headers: {
            'content-type': 'application/octet-stream',
            'x-omnory-part-sha256': hash,
          },
          body: data as BodyInit,
        }),
      );
    }
    await this.retrying(check, () =>
      this.send(`${base}/${upload.uploadId}/complete`, {
        method: 'POST',
        json: { parts: chunks.map((c) => c.hash) },
        timeoutMs: BODY_TIMEOUT,
      }),
    );
  }

  private async retrying<T>(check: () => void, run: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      check();
      try {
        return await run();
      } catch (error) {
        const delay = RETRY_DELAYS[attempt];
        if (delay === undefined || !transient(error)) throw error;
        await this.wait(delay);
      }
    }
  }

  async getBlob(key: string): Promise<Uint8Array | null> {
    const response = await this.send(`/blobs/${key}`, { timeoutMs: DOWNLOAD_TIMEOUT }, true);
    return response ? new Uint8Array(await response.arrayBuffer()) : null;
  }

  async retain(keys: readonly string[]): Promise<void> {
    await this.send('/blobs/retain', { method: 'POST', json: { keys } });
  }

  async verify(keys: readonly string[]): Promise<string[]> {
    const response = await this.send('/blobs/verify', { method: 'POST', json: { keys } });
    return ((await response!.json()) as { missing: string[] }).missing;
  }

  async usage(): Promise<VaultUsage> {
    return (await (await this.send('/usage'))!.json()) as VaultUsage;
  }

  async devices(): Promise<{ self: string; devices: DeviceInfo[] }> {
    return (await (await this.send('/devices'))!.json()) as { self: string; devices: DeviceInfo[] };
  }

  async revoke(deviceId: string): Promise<void> {
    await this.send(`/devices/${deviceId}`, { method: 'DELETE' });
  }

  async invite(): Promise<{ inviteId: string; secret: string; expiresAt: number }> {
    return (await (await this.send('/invites', { method: 'POST' }))!.json()) as {
      inviteId: string;
      secret: string;
      expiresAt: number;
    };
  }
}

export function joinRemoteVault(
  baseUrl: string,
  input: {
    vaultId: string;
    inviteId: string;
    secret: string;
    deviceName: string;
    entitlement: string;
  },
  fetcher: Fetcher = defaultFetcher,
): Promise<{ deviceId: string; token: string }> {
  return requestJson(fetcher, joinUrl(baseUrl, `/v1/vaults/${input.vaultId}/devices`), {
    method: 'POST',
    headers: { [ENTITLEMENT_HEADER]: input.entitlement },
    json: { inviteId: input.inviteId, secret: input.secret, deviceName: input.deviceName },
  });
}

export function recoverRemoteVault(
  baseUrl: string,
  input: { vaultId: string; deviceName: string; entitlement: string },
  fetcher: Fetcher = defaultFetcher,
): Promise<{ deviceId: string; token: string }> {
  return requestJson(fetcher, joinUrl(baseUrl, `/v1/vaults/${input.vaultId}/devices/recover`), {
    method: 'POST',
    headers: { [ENTITLEMENT_HEADER]: input.entitlement },
    json: { deviceName: input.deviceName },
  });
}
