import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import {
  equalHex,
  type Entitlement,
  secretToken,
  sha256,
  type SigningKeys,
  verifyEntitlement,
} from '../../core/crypto.ts';
import {
  AppError,
  badRequest,
  conflict,
  forbidden,
  notFound,
  paymentRequired,
  tooLarge,
  unauthorized,
  unavailable,
} from '../../core/errors.ts';
import type { Credentials } from '../../core/http.ts';
import type { Metrics } from '../../core/metrics.ts';
import { INVITE_TTL, MAX_PULL_BYTES, ORPHAN_GRACE, SEAL_OVERHEAD } from '../../domain/constants.ts';
import type { Limits } from '../../domain/plans.ts';
import type { VaultAccess } from '../../domain/types.ts';
import type { BlobStore } from '../../infra/blob-store/blob-store.ts';
import { objectKey } from '../../repositories/blob/blob.repository.ts';
import type { UnitOfWork } from '../../repositories/index.ts';
import type { RateLimitService } from '../rate-limit/rate-limit.service.ts';
import type { LiveHub } from '../live/live.hub.ts';
import { admitOwner, countPeople } from '../../domain/seats.ts';

interface OpInput {
  key: string;
  ct: string;
  base?: number;
}

const quotaExceeded = (limits: Limits, used: number) =>
  paymentRequired('quota_exceeded', { limitBytes: limits.storageBytes, usedBytes: used });

export class SyncService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly blobs: BlobStore,
    private readonly keys: SigningKeys,
    private readonly rateLimits: RateLimitService,
    private readonly metrics: Metrics,
    private readonly live: LiveHub | null = null,
  ) {}

  async verifyEntitlement(
    token: string | undefined,
    vaultId: string,
    now: number,
  ): Promise<Entitlement> {
    const claims = token ? verifyEntitlement(this.keys.publicKey, token, vaultId, now) : null;
    if (!claims) throw new AppError(401, 'entitlement_required');
    await this.uow.repos.vaults.updateLimits(vaultId, claims.limits);
    return claims;
  }

  async authenticateDevice(
    credentials: Credentials | null,
    vaultId: string,
    now: number,
  ): Promise<string> {
    if (!credentials) throw unauthorized();
    const devices = this.uow.repos.devices;
    const row = await devices.credentials(vaultId, credentials.id);
    if (!row || row.revoked || !equalHex(row.token_hash, sha256(credentials.secret)))
      throw unauthorized();
    await this.rateLimits.throttle(`device:${credentials.id}`, 1200, 60_000, now);
    await devices.touch(credentials.id, now);
    return credentials.id;
  }

  async join(
    vaultId: string,
    entitlement: Entitlement,
    input: { inviteId: string; secret: string; deviceName: string },
    ip: string,
    now: number,
  ) {
    await this.rateLimits.consume(`join:${ip}`, 20, 60_000, now);
    const joined = await this.uow.transaction(async (r) => {
      if (!(await r.vaults.lockUsage(vaultId))) return null;
      const invite = await r.invites.consume(input.inviteId, vaultId);
      if (!invite || invite.expires_at < now || !equalHex(invite.secret_hash, sha256(input.secret)))
        return null;
      const admission = admitOwner(await r.devices.activeSeats(vaultId, now), entitlement.limits);
      if (!admission.ok) throw paymentRequired(admission.code, { limit: admission.limit });
      const deviceId = randomUUID();
      const token = secretToken();
      await r.devices.create(deviceId, vaultId, sha256(token), input.deviceName, now);
      return { deviceId, token };
    });
    if (!joined) throw forbidden('invalid_invite');
    return joined;
  }

  async recover(
    vaultId: string,
    entitlement: Entitlement,
    deviceName: string,
    ip: string,
    now: number,
  ) {
    await this.rateLimits.consume(`recover:${ip}`, 10, 60_000, now);
    const recovered = await this.uow.transaction(async (r) => {
      if (!(await r.vaults.lockUsage(vaultId))) return null;
      const admission = admitOwner(await r.devices.activeSeats(vaultId, now), entitlement.limits);
      if (!admission.ok) throw paymentRequired(admission.code, { limit: admission.limit });
      const deviceId = randomUUID();
      const token = secretToken();
      await r.devices.create(deviceId, vaultId, sha256(token), deviceName, now);
      return { deviceId, token };
    });
    if (!recovered) throw notFound();
    return recovered;
  }

  async invite(access: VaultAccess, now: number) {
    const id = randomUUID();
    const secret = secretToken();
    const r = this.uow.repos;
    await r.invites.purgeExpired(now, access.vaultId);
    await r.invites.create(id, access.vaultId, sha256(secret), now + INVITE_TTL);
    return { inviteId: id, secret, expiresAt: now + INVITE_TTL };
  }

  async devices(access: VaultAccess) {
    const rows = await this.uow.repos.devices.list(access.vaultId);
    return {
      self: access.deviceId,
      devices: rows.map((d) => ({
        id: d.id,
        name: d.name,
        createdAt: d.created_at,
        lastSeen: d.last_seen,
        revoked: d.revoked,
      })),
    };
  }

  async revoke(access: VaultAccess, deviceId: string): Promise<void> {
    if (!(await this.uow.repos.devices.revoke(access.vaultId, deviceId))) throw notFound();
    this.live?.revalidate(access.vaultId);
  }

  async usage(access: VaultAccess, now = Date.now()) {
    const [usage] = await this.uow.repos.vaults.usage([access.vaultId], now);
    return {
      plan: access.entitlement.plan,
      limits: access.entitlement.limits,
      usedBytes: (usage?.op_bytes ?? 0) + (usage?.blob_bytes ?? 0),
      devices: usage?.devices ?? 0,
      people: countPeople(await this.uow.repos.devices.activeSeats(access.vaultId, now)),
    };
  }

  async push(access: VaultAccess, ops: readonly OpInput[]): Promise<number> {
    const { vaultId, deviceId, entitlement } = access;
    const cursor = await this.uow.transaction(async (r) => {
      const vault = await r.vaults.lockUsage(vaultId);
      if (!vault) throw notFound();
      const sizes = await r.ops.sizes(
        vaultId,
        ops.map((o) => o.key),
      );
      const guarded = ops.filter((op) => op.base !== undefined);
      if (guarded.length > 0) {
        const newest = await r.ops.foreignSeqs(
          vaultId,
          guarded.map((op) => op.key),
          deviceId,
        );
        if (guarded.some((op) => (newest.get(op.key) ?? 0) > op.base!)) throw conflict('stale_ops');
      }
      let delta = 0;
      for (const op of ops) {
        delta += op.ct.length - (sizes.get(op.key) ?? 0);
        sizes.set(op.key, op.ct.length);
      }
      const used = vault.op_bytes + vault.blob_bytes;
      if (delta > 0 && used + delta > entitlement.limits.storageBytes)
        throw quotaExceeded(entitlement.limits, used);
      for (const op of ops) await r.ops.replace(vaultId, op.key, op.ct, deviceId);
      await r.vaults.addOpBytes(vaultId, delta);
      return r.ops.cursor(vaultId);
    });
    this.metrics.inc('sync_ops_pushed_total', {}, ops.length);
    if (ops.length > 0) this.live?.publish(vaultId, cursor, deviceId);
    return cursor;
  }

  async pull(access: VaultAccess, since: number, limit: number) {
    const r = this.uow.repos;
    const ops = await r.ops.page(access.vaultId, since, limit, MAX_PULL_BYTES);
    const cursor = await r.ops.cursor(access.vaultId);
    return { ops, more: ops.length > 0 && ops[ops.length - 1]!.seq < cursor, cursor };
  }

  async putBlob(
    access: VaultAccess,
    key: string,
    body: Readable,
    size: number,
    now: number,
  ): Promise<void> {
    const { vaultId, entitlement } = access;
    if (!Number.isSafeInteger(size) || size <= 0) throw new AppError(411, 'length_required');
    if (size > entitlement.limits.fileBytes + SEAL_OVERHEAD)
      throw tooLarge('file_too_large', { limitBytes: entitlement.limits.fileBytes });
    const reserved = await this.uow.transaction(async (r) => {
      const vault = await r.vaults.lockUsage(vaultId);
      if (!vault) throw notFound();
      const existing = await r.blobs.find(vaultId, key);
      if (existing?.pending) throw conflict('upload_in_progress');
      if (existing) {
        await r.blobs.unorphan(vaultId, [key]);
        return false;
      }
      const used = vault.op_bytes + vault.blob_bytes;
      if (used + size > entitlement.limits.storageBytes)
        throw quotaExceeded(entitlement.limits, used);
      await r.vaults.addBlobBytes(vaultId, size);
      await r.blobs.reserve(vaultId, key, size, now);
      await r.blobs.unqueueDeletion(objectKey(vaultId, key));
      return true;
    });
    if (!reserved) {
      body.resume();
      return;
    }
    try {
      await this.blobs.put(objectKey(vaultId, key), body, size);
    } catch (error) {
      await this.uow.transaction(async (r) => {
        if (await r.uploads.find(vaultId, key)) return;
        if (await r.blobs.remove(vaultId, key, false)) await r.vaults.addBlobBytes(vaultId, -size);
      });
      if ((error as Error).message === 'size mismatch') throw badRequest('upload_size_mismatch');
      throw unavailable('storage_unavailable');
    }
    if (!(await this.uow.repos.blobs.markStored(vaultId, key, now)))
      throw conflict('upload_expired');
    this.metrics.inc('sync_blob_bytes_uploaded_total', {}, size);
  }

  async getBlob(access: VaultAccess, key: string) {
    const row = await this.uow.repos.blobs.find(access.vaultId, key);
    const object =
      row && !row.pending ? await this.blobs.get(objectKey(access.vaultId, key)) : null;
    if (!object) throw notFound();
    return object;
  }

  async deleteBlob(access: VaultAccess, key: string, now: number): Promise<void> {
    await this.uow.transaction(async (r) => {
      const removed = await r.blobs.remove(access.vaultId, key);
      if (!removed) return;
      await r.vaults.addBlobBytes(access.vaultId, -removed.size);
      await r.blobs.queueDeletion(objectKey(access.vaultId, key), now);
    });
  }

  async verifyBlobs(access: VaultAccess, keys: readonly string[]): Promise<string[]> {
    const { vaultId } = access;
    const missing: string[] = [];
    for (const key of keys) {
      const row = await this.uow.repos.blobs.find(vaultId, key);
      if (row?.pending) continue;
      const object = row ? await this.blobs.get(objectKey(vaultId, key)) : null;
      if (object) {
        object.body.destroy();
        continue;
      }
      if (row)
        await this.uow.transaction(async (r) => {
          const removed = await r.blobs.remove(vaultId, key);
          if (removed) await r.vaults.addBlobBytes(vaultId, -removed.size);
        });
      missing.push(key);
    }
    this.metrics.inc('sync_blobs_missing_total', {}, missing.length);
    return missing;
  }

  retain(access: VaultAccess, keys: readonly string[], now: number) {
    return this.uow.transaction(async (r) => ({
      restored: await r.blobs.unorphan(access.vaultId, keys),
      orphaned: await r.blobs.orphanAllExcept(access.vaultId, keys, now, now - ORPHAN_GRACE),
    }));
  }
}
