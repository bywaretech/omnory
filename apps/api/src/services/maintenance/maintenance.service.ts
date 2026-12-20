import type { Logger } from '../../core/logger.ts';
import type { Metrics } from '../../core/metrics.ts';
import { DAY_MS, PENDING_UPLOAD_TTL } from '../../domain/constants.ts';
import type { BlobStore } from '../../infra/blob-store/blob-store.ts';
import type { Db } from '../../infra/database/database.ts';
import { objectKey } from '../../repositories/blob/blob.repository.ts';
import type { UnitOfWork } from '../../repositories/index.ts';

const LOCK = 7340212;
const BATCH = 500;

interface SweepReport {
  expiredBlobs: number;
  deletedObjects: number;
  failedObjects: number;
  purgedRows: number;
}

export class MaintenanceService {
  constructor(
    private readonly db: Db,
    private readonly uow: UnitOfWork,
    private readonly blobs: BlobStore,
    private readonly logger: Logger,
    private readonly metrics?: Metrics,
  ) {}

  async sweep(now: number): Promise<SweepReport | null> {
    return this.db.tx(async (q) => {
      const locked = await q.one<{ locked: boolean }>(
        'SELECT pg_try_advisory_xact_lock($1, hashtext(current_schema())) AS locked',
        [LOCK],
      );
      return locked?.locked ? this.run(now) : null;
    });
  }

  private async run(now: number): Promise<SweepReport> {
    const r = this.uow.repos;
    const purgedRows =
      (await r.loginCodes.purgeExpired(now)) +
      (await r.sessions.purgeExpired(now)) +
      (await r.invites.purgeExpired(now)) +
      (await r.challenges.purgeExpired(now)) +
      (await r.passkeys.purgeExpired(now)) +
      (await r.rateLimits.purgeBefore(Math.floor(now / 60_000) - 60 * 24));

    const pendingBefore = now - PENDING_UPLOAD_TTL;
    const expired = await r.blobs.expired(now, DAY_MS, pendingBefore, BATCH);
    for (const blob of expired) {
      const object = objectKey(blob.vault_id, blob.key);
      const upload = await this.uow.transaction(async (t) => {
        await t.vaults.lockUsage(blob.vault_id);
        const open = await t.uploads.find(blob.vault_id, blob.key);
        const removed = await t.blobs.removeExpired(
          blob.vault_id,
          blob.key,
          now,
          DAY_MS,
          pendingBefore,
        );
        if (!removed) return null;
        await t.vaults.addBlobBytes(blob.vault_id, -removed.size);
        await t.blobs.queueDeletion(object, now);
        return open;
      });
      if (upload) await this.blobs.abortUpload(object, upload.store_id).catch(() => undefined);
    }

    let deletedObjects = 0;
    let failedObjects = 0;
    for (const { object_key } of await r.blobs.pendingDeletions(BATCH)) {
      const [vaultId, key] = object_key.split('/') as [string, string];
      try {
        // Under the vault lock, so an upload of the same file cannot start in between.
        await this.uow.transaction(async (t) => {
          await t.vaults.lockUsage(vaultId);
          if (!(await t.blobs.find(vaultId, key))) {
            await this.blobs.delete(object_key);
            deletedObjects++;
          }
          await t.blobs.completeDeletion(object_key);
        });
      } catch {
        failedObjects++;
      }
    }
    const report = { expiredBlobs: expired.length, deletedObjects, failedObjects, purgedRows };
    if (expired.length || deletedObjects || failedObjects)
      this.logger.log('info', 'maintenance sweep', { ...report });
    this.metrics?.inc('maintenance_runs_total');
    if (failedObjects)
      this.metrics?.inc('maintenance_object_delete_failures_total', {}, failedObjects);
    return report;
  }
}
