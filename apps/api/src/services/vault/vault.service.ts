import type { ShareService } from '../share/share.service.ts';
import { randomUUID } from 'node:crypto';
import { secretToken, sha256, signEntitlement, type SigningKeys } from '../../core/crypto.ts';
import { notFound, paymentRequired } from '../../core/errors.ts';
import { ENTITLEMENT_TTL } from '../../domain/constants.ts';
import type { Limits } from '../../domain/plans.ts';
import type { AccountSession } from '../../domain/types.ts';
import type { Repositories, UnitOfWork } from '../../repositories/index.ts';
import type { PlanService } from '../plan/plan.service.ts';

export class VaultService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly plans: PlanService,
    private readonly keys: SigningKeys,
    private readonly maxVaultsPerAccount: number,
    private readonly sharing: ShareService,
  ) {}

  async create(session: AccountSession, deviceName: string, now: number) {
    const vaultId = randomUUID();
    const deviceId = randomUUID();
    const token = secretToken();
    await this.uow.transaction(async (r) => {
      await r.accounts.lock(session.accountId);
      if ((await r.vaultOwners.count(session.accountId)) >= this.maxVaultsPerAccount)
        throw paymentRequired('vault_limit', { limit: this.maxVaultsPerAccount });
      const plan = await this.plans.effectiveFor(r, session.accountId, now);
      await r.vaultOwners.add(vaultId, session.accountId, now);
      await r.vaults.create(vaultId, plan.limits, now);
      await r.devices.create(deviceId, vaultId, sha256(token), deviceName, now);
    });
    return { vaultId, deviceId, token };
  }

  async remove(session: AccountSession, vaultId: string, now: number): Promise<void> {
    await this.uow.transaction(async (r) => {
      if (!(await r.vaultOwners.remove(vaultId, session.accountId))) throw notFound();
      await VaultService.purge(r, [vaultId], now);
    });
  }

  static async purge(r: Repositories, vaultIds: readonly string[], now: number): Promise<void> {
    if (vaultIds.length === 0) return;
    await r.blobs.queueVaults(vaultIds, now);
    await r.vaults.deleteMany(vaultIds);
  }

  async entitlement(session: AccountSession, vaultId: string, now: number, shareId?: string) {
    const r = this.uow.repos;
    const vaults = await r.vaultOwners.listVaultIds(session.accountId);
    if (!vaults.includes(vaultId))
      return this.sharing.entitlement(session.accountId, vaultId, now, shareId);
    const plan = await this.plans.effectiveFor(r, session.accountId, now);
    const usage = await r.vaults.usage(vaults, now);
    const others = usage
      .filter((v) => v.id !== vaultId)
      .reduce((n, v) => n + v.op_bytes + v.blob_bytes, 0);
    const limits: Limits = {
      ...plan.limits,
      storageBytes: Math.max(0, plan.limits.storageBytes - others),
    };
    const expiresAt = now + ENTITLEMENT_TTL;
    const token = signEntitlement(this.keys.privateKey, {
      v: 1,
      vault: vaultId,
      plan: plan.id,
      limits,
      iat: now,
      exp: expiresAt,
    });
    return { token, expiresAt, plan: this.plans.toPublic(plan), limits };
  }
}
