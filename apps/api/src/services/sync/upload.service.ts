import { createHash, randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import {
  AppError,
  badRequest,
  conflict,
  notFound,
  paymentRequired,
  tooLarge,
  unavailable,
} from '../../core/errors.ts';
import type { Metrics } from '../../core/metrics.ts';
import { SEAL_OVERHEAD, UPLOAD_PART_BYTES, UPLOAD_TAKEOVER_IDLE } from '../../domain/constants.ts';
import type { VaultAccess } from '../../domain/types.ts';
import { type BlobStore, collect, UploadRejected } from '../../infra/blob-store/blob-store.ts';
import { objectKey } from '../../repositories/blob/blob.repository.ts';
import type { PartRow, UploadRow } from '../../repositories/blob/upload.repository.ts';
import type { Repositories, UnitOfWork } from '../../repositories/index.ts';

type Plan =
  | { kind: 'done' }
  | { kind: 'resume'; upload: UploadRow }
  | { kind: 'create'; pendingSize: number | null; stale: UploadRow | null };

export type Begun =
  | { done: true }
  | {
      done: false;
      uploadId: string;
      partSize: number;
      parts: { part: number; sha256: string; stored: boolean }[];
    };

const partCount = (upload: { size: number; part_size: number }) =>
  Math.ceil(upload.size / upload.part_size);
const uploadMissing = () => notFound('upload_not_found');

/**
 * Attachments in parts. A part number holds a single hash per upload and nothing becomes readable
 * until every part matches the hashes declared at completion, so bytes from two different
 * encryptions can never be mixed, whatever the object store tolerates.
 */
export class UploadService {
  // A retried completion must not judge the upload while the first one is still assembling it.
  private readonly completing = new Set<string>();

  constructor(
    private readonly uow: UnitOfWork,
    private readonly blobs: BlobStore,
    private readonly metrics: Metrics,
    private readonly partBytes = UPLOAD_PART_BYTES,
  ) {}

  async begin(
    access: VaultAccess,
    key: string,
    size: number,
    restart: boolean,
    now: number,
  ): Promise<Begun> {
    const { limits } = access.entitlement;
    if (!Number.isSafeInteger(size) || size <= 0) throw badRequest('invalid_size');
    if (size > limits.fileBytes + SEAL_OVERHEAD)
      throw tooLarge('file_too_large', { limitBytes: limits.fileBytes });

    const first = await this.uow.transaction((r) => this.plan(r, access, key, size, restart, now));
    if (first.kind !== 'create') return this.describe(first);

    const object = objectKey(access.vaultId, key);
    const storeId = await this.storage(() => this.blobs.createUpload(object));
    let unused = true;
    let replaced: UploadRow | null = null;
    try {
      const plan = await this.uow.transaction(async (r) => {
        const current = await this.plan(r, access, key, size, restart, now);
        if (current.kind !== 'create') return current;
        const { pendingSize, stale } = current;
        if (stale) await r.uploads.remove(stale.id);
        if (pendingSize === null) await r.blobs.reserve(access.vaultId, key, size, now);
        else await r.blobs.touchPending(access.vaultId, key, size, now);
        await r.vaults.addBlobBytes(access.vaultId, size - (pendingSize ?? 0));
        await r.blobs.unqueueDeletion(object);
        const upload: UploadRow = {
          id: randomUUID(),
          vault_id: access.vaultId,
          key,
          device_id: access.deviceId,
          store_id: storeId,
          size,
          part_size: this.partBytes,
          updated_at: now,
        };
        await r.uploads.create(upload);
        unused = false;
        replaced = stale;
        return { kind: 'resume' as const, upload };
      });
      return await this.describe(plan);
    } finally {
      if (unused) await this.abort(object, storeId);
      const stale = replaced as UploadRow | null;
      if (stale) await this.abort(object, stale.store_id);
    }
  }

  private async plan(
    r: Repositories,
    access: VaultAccess,
    key: string,
    size: number,
    restart: boolean,
    now: number,
  ): Promise<Plan> {
    const { vaultId, deviceId, entitlement } = access;
    const vault = await r.vaults.lockUsage(vaultId);
    if (!vault) throw notFound();
    const row = await r.blobs.find(vaultId, key);
    if (row && !row.pending) {
      await r.blobs.unorphan(vaultId, [key]);
      return { kind: 'done' };
    }
    const upload = row ? await r.uploads.find(vaultId, key) : null;
    if (row) {
      if (!upload) throw conflict('upload_in_progress');
      if (upload.device_id === deviceId && upload.size === size && !restart) {
        await r.uploads.touch(upload.id, now);
        await r.blobs.touchPending(vaultId, key, size, now);
        return { kind: 'resume', upload };
      }
      if (upload.device_id !== deviceId && now - upload.updated_at < UPLOAD_TAKEOVER_IDLE)
        throw conflict('upload_in_progress');
    }
    const used = vault.op_bytes + vault.blob_bytes;
    if (used - (row?.size ?? 0) + size > entitlement.limits.storageBytes)
      throw paymentRequired('quota_exceeded', {
        limitBytes: entitlement.limits.storageBytes,
        usedBytes: used,
      });
    return { kind: 'create', pendingSize: row?.size ?? null, stale: upload };
  }

  private async describe(plan: Plan): Promise<Begun> {
    if (plan.kind !== 'resume') return { done: true };
    const parts = await this.uow.repos.uploads.parts(plan.upload.id);
    return {
      done: false,
      uploadId: plan.upload.id,
      partSize: plan.upload.part_size,
      parts: parts.map(({ part, sha256, etag }) => ({ part, sha256, stored: etag !== null })),
    };
  }

  async putPart(
    access: VaultAccess,
    key: string,
    uploadId: string,
    part: number,
    input: { body: Readable; length: number; sha256: string },
    now: number,
  ): Promise<void> {
    const upload = await this.owned(access, key, uploadId);
    if (!upload) throw uploadMissing();
    const count = partCount(upload);
    if (part < 1 || part > count) throw badRequest('invalid_part');
    const expected = part < count ? upload.part_size : upload.size - upload.part_size * (count - 1);
    if (input.length !== expected) throw badRequest('upload_size_mismatch');
    const data = await collect(input.body, expected).catch(() => {
      throw badRequest('upload_size_mismatch');
    });
    if (createHash('sha256').update(data).digest('hex') !== input.sha256)
      throw badRequest('part_checksum_mismatch');

    await this.uow.transaction(async (r) => {
      await r.vaults.lockUsage(access.vaultId);
      if ((await r.uploads.find(access.vaultId, key))?.id !== upload.id) throw uploadMissing();
      if ((await r.uploads.claimPart(upload.id, part, input.sha256)) !== input.sha256)
        throw conflict('part_conflict');
    });
    const object = objectKey(access.vaultId, key);
    let etag: string;
    try {
      etag = await this.blobs.putPart(object, upload.store_id, part, data);
    } catch (error) {
      if (!(error instanceof UploadRejected)) throw unavailable('storage_unavailable');
      await this.discard(upload);
      throw uploadMissing();
    }
    await this.uow.transaction(async (r) => {
      await r.vaults.lockUsage(access.vaultId);
      if ((await r.uploads.find(access.vaultId, key))?.id !== upload.id) throw uploadMissing();
      await r.uploads.storedPart(upload.id, part, etag);
      await r.uploads.touch(upload.id, now);
      await r.blobs.touchPending(access.vaultId, key, upload.size, now);
    });
    this.metrics.inc('sync_blob_bytes_uploaded_total', {}, data.length);
  }

  async complete(
    access: VaultAccess,
    key: string,
    uploadId: string,
    hashes: readonly string[],
    now: number,
  ): Promise<void> {
    const upload = await this.owned(access, key, uploadId);
    if (!upload) {
      // A retry after a lost response: the file is already there.
      if (await this.isStored(access.vaultId, key)) return;
      throw uploadMissing();
    }
    if (hashes.length !== partCount(upload)) throw badRequest('invalid_parts');
    const parts = await this.uow.repos.uploads.parts(upload.id);
    const received = new Map(parts.flatMap((p) => (p.etag ? [[p.part, p.sha256]] : [])));
    const missing = hashes.flatMap((hash, i) => (received.get(i + 1) === hash ? [] : [i + 1]));
    if (missing.length > 0) throw new AppError(409, 'upload_incomplete', { missing });
    if (this.completing.has(upload.id)) throw unavailable('upload_completing');
    this.completing.add(upload.id);
    try {
      await this.assemble(access, upload, parts, now);
    } finally {
      this.completing.delete(upload.id);
    }
  }

  private async assemble(
    access: VaultAccess,
    upload: UploadRow,
    parts: readonly PartRow[],
    now: number,
  ): Promise<void> {
    const { key } = upload;
    const object = objectKey(access.vaultId, key);
    await this.uow.repos.uploads.touch(upload.id, now);
    await this.uow.repos.blobs.touchPending(access.vaultId, key, upload.size, now);
    try {
      await this.blobs.completeUpload(
        object,
        upload.store_id,
        parts.map((p) => ({ part: p.part, etag: p.etag! })),
      );
    } catch (error) {
      // The store may have assembled the object before failing to answer.
      if ((await this.storage(() => this.blobs.size(object))) !== upload.size) {
        if (!(error instanceof UploadRejected)) throw unavailable('storage_unavailable');
        await this.discard(upload);
        throw uploadMissing();
      }
    }
    if ((await this.storage(() => this.blobs.size(object))) !== upload.size) {
      await this.discard(upload);
      throw uploadMissing();
    }
    const stored = await this.uow.transaction(async (r) => {
      await r.vaults.lockUsage(access.vaultId);
      const current = await r.uploads.find(access.vaultId, key);
      if (current?.id === upload.id) {
        if (!(await r.blobs.markStored(access.vaultId, key, now))) return false;
        await r.uploads.remove(upload.id);
        return true;
      }
      const row = await r.blobs.find(access.vaultId, key);
      if (!row) await r.blobs.queueDeletion(object, now);
      return row !== null && !row.pending;
    });
    if (!stored) throw conflict('upload_expired');
  }

  private async owned(
    access: VaultAccess,
    key: string,
    uploadId: string,
  ): Promise<UploadRow | null> {
    const upload = await this.uow.repos.uploads.find(access.vaultId, key);
    return upload?.id === uploadId && upload.device_id === access.deviceId ? upload : null;
  }

  private async isStored(vaultId: string, key: string): Promise<boolean> {
    const row = await this.uow.repos.blobs.find(vaultId, key);
    return row !== null && !row.pending;
  }

  private async discard(upload: UploadRow): Promise<void> {
    await this.uow.transaction(async (r) => {
      await r.vaults.lockUsage(upload.vault_id);
      if ((await r.uploads.find(upload.vault_id, upload.key))?.id !== upload.id) return;
      await r.uploads.remove(upload.id);
      const removed = await r.blobs.remove(upload.vault_id, upload.key, false);
      if (removed) await r.vaults.addBlobBytes(upload.vault_id, -removed.size);
    });
    await this.abort(objectKey(upload.vault_id, upload.key), upload.store_id);
  }

  private async abort(object: string, storeId: string): Promise<void> {
    await this.blobs.abortUpload(object, storeId).catch(() => undefined);
  }

  private async storage<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch {
      throw unavailable('storage_unavailable');
    }
  }
}
