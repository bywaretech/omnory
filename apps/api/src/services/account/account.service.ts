import type { Profile } from '../../core/account-settings.ts';
import { badGateway, badRequest, unauthorized } from '../../core/errors.ts';
import type { Metrics } from '../../core/metrics.ts';
import type { AccountSession } from '../../domain/types.ts';
import type { BillingProvider } from '../../infra/billing/billing.provider.ts';
import type { UnitOfWork } from '../../repositories/index.ts';
import type { PlanService } from '../plan/plan.service.ts';
import { VaultService } from '../vault/vault.service.ts';

const FINAL_STATUSES = new Set(['canceled', 'incomplete_expired']);

export class AccountService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly plans: PlanService,
    private readonly billing: BillingProvider | null,
    private readonly metrics: Metrics,
  ) {}

  async updateProfile(accountId: string, profile: Profile, now: number) {
    await this.uow.repos.accounts.updateProfile(accountId, profile);
    return this.summary(accountId, now);
  }

  async summary(accountId: string, now: number) {
    const r = this.uow.repos;
    const account = await r.accounts.findById(accountId);
    if (!account) throw unauthorized();
    const subscription = await r.subscriptions.findByAccount(accountId);
    const plan = this.plans.catalog.effective(subscription, now);
    const vaults = await r.vaults.usage(await r.vaultOwners.listVaultIds(accountId), now);
    return {
      id: account.id,
      email: account.email,
      profile: { name: account.display_name, avatar: account.avatar },
      createdAt: account.created_at,
      plan: this.plans.toPublic(plan),
      subscription: subscription
        ? {
            planId: subscription.plan_id,
            status: subscription.status,
            currentPeriodEnd: subscription.current_period_end,
            pastDueSince: subscription.past_due_since,
            provider: subscription.provider,
          }
        : null,
      usage: {
        usedBytes: vaults.reduce((n, v) => n + v.op_bytes + v.blob_bytes, 0),
        vaults: vaults.map((v) => ({
          id: v.id,
          createdAt: v.created_at,
          usedBytes: v.op_bytes + v.blob_bytes,
          devices: v.devices,
        })),
      },
      billing: { enabled: this.plans.billingEnabled, provider: this.billing?.id ?? null },
      mfa: {
        enabled: Boolean((await r.mfa.state(accountId))?.totp_enabled_at),
        recoveryCodesLeft: await r.recoveryCodes.remaining(accountId),
      },
    };
  }

  async export(session: AccountSession, now: number) {
    const r = this.uow.repos;
    const summary = await this.summary(session.accountId, now);
    const vaultIds = summary.usage.vaults.map((v) => v.id);
    const account = await r.accounts.findById(session.accountId);
    if (!account) throw unauthorized();
    return {
      format: 'omnory-account-export',
      version: 1,
      exportedAt: now,
      note: 'Vault contents are end-to-end encrypted and cannot be read by the server. Export them from the app (Backup).',
      account: {
        id: summary.id,
        email: summary.email,
        createdAt: summary.createdAt,
        profile: summary.profile,
      },
      access: {
        loginCountries: account.login_countries,
        backupCountries: account.backup_countries,
      },
      plan: summary.plan,
      subscription: summary.subscription,
      usage: summary.usage,
      sessions: await r.sessions.listForAccount(session.accountId),
      devices: await r.devices.listForVaults(vaultIds),
      billingEvents: await r.billingEvents.listForAccount(session.accountId),
      sharing: await r.shares.accountExport(session.accountId, session.email),
      passkeys: (await r.passkeys.list(session.accountId)).map((p) => ({
        name: p.name,
        createdAt: p.created_at,
        lastUsedAt: p.last_used_at,
      })),
    };
  }

  async delete(session: AccountSession, confirmEmail: string, now: number): Promise<void> {
    if (confirmEmail !== session.email) throw badRequest('confirmation_mismatch');
    const subscription = await this.uow.repos.subscriptions.findByAccount(session.accountId);
    if (
      subscription?.subscription_id &&
      !FINAL_STATUSES.has(subscription.status) &&
      this.billing?.id === subscription.provider
    ) {
      try {
        await this.billing.cancelSubscription(subscription.subscription_id);
      } catch {
        throw badGateway('billing_unavailable');
      }
    }
    await this.uow.transaction(async (r) => {
      await VaultService.purge(r, await r.vaultOwners.listVaultIds(session.accountId), now);
      await r.loginCodes.deleteForEmail(session.email);
      await r.accounts.delete(session.accountId);
    });
    this.metrics.inc('accounts_deleted_total');
  }
}
