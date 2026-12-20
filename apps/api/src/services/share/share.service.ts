import { randomUUID } from 'node:crypto';
import {
  equalHex,
  secretToken,
  sha256,
  signEntitlement,
  type Entitlement,
  type SigningKeys,
} from '../../core/crypto.ts';
import {
  badRequest,
  forbidden,
  notFound,
  paymentRequired,
  unauthorized,
} from '../../core/errors.ts';
import type { AccountSession } from '../../domain/types.ts';
import type { UnitOfWork, Repositories } from '../../repositories/index.ts';
import type { ShareRow } from '../../repositories/share/share.repository.ts';
import type { PlanService } from '../plan/plan.service.ts';
import type { RegionService } from '../account/region.service.ts';
import type { RateLimitService } from '../rate-limit/rate-limit.service.ts';
import { ENTITLEMENT_TTL } from '../../domain/constants.ts';
import { admitGuest } from '../../domain/seats.ts';

export interface LiveIdentity {
  role: 'owner' | 'editor' | 'viewer';
  user: string | null;
  name: string;
  avatar: string | null;
}

export class ShareService {
  onAccessChange: (vaultId: string) => void = () => undefined;

  constructor(
    private readonly uow: UnitOfWork,
    private readonly plans: PlanService,
    private readonly keys: SigningKeys,
    private readonly regions: RegionService,
    private readonly rate: RateLimitService,
  ) {}
  private public(s: ShareRow) {
    return {
      id: s.id,
      vaultId: s.vault_id,
      email: s.target_email,
      role: s.role,
      expiresAt: s.expires_at,
      createdAt: s.created_at,
      revoked: s.revoked,
    };
  }
  async owner(r: Repositories, session: AccountSession, vault: string) {
    if (!(await r.vaultOwners.listVaultIds(session.accountId)).includes(vault))
      throw forbidden('not_owner');
  }
  private active(s: ShareRow | null, now: number): ShareRow {
    if (!s || s.revoked || s.expires_at <= now) throw notFound('share_unavailable');
    return s;
  }
  private live(s: ShareRow | null, now: number): ShareRow {
    if (!s) throw notFound('share_unavailable');
    if (s.revoked || s.expires_at <= now) throw forbidden('share_revoked');
    return s;
  }
  async create(
    session: AccountSession,
    vault: string,
    input: {
      role: 'viewer' | 'editor';
      email: string | null;
      proof: string;
      salt: string;
      wrappedKey: string;
      expiresAt: number;
    },
    now: number,
  ) {
    await this.rate.consume(`share-create:${session.accountId}`, 20, 60_000, now);
    if (input.email === session.email) throw badRequest('share_self');
    if (input.expiresAt <= now || input.expiresAt > now + 90 * 86400_000)
      throw badRequest('share_expiry');
    return this.uow.transaction(async (r) => {
      await r.accounts.lock(session.accountId);
      await this.owner(r, session, vault);
      if ((await r.shares.count(vault)) >= 100) throw badRequest('share_limit');
      const s: ShareRow = {
        id: randomUUID(),
        vault_id: vault,
        owner_id: session.accountId,
        target_email: input.email,
        role: input.role,
        proof_hash: sha256(input.proof),
        salt: input.salt,
        wrapped_key: input.wrappedKey,
        expires_at: input.expiresAt,
        created_at: now,
        revoked: false,
      };
      await r.shares.create(s);
      return this.public(s);
    });
  }
  async list(session: AccountSession, vault: string) {
    await this.owner(this.uow.repos, session, vault);
    return Promise.all(
      (await this.uow.repos.shares.list(vault)).map(async (s) => ({
        ...this.public(s),
        members: await this.uow.repos.shares.members(s.id),
      })),
    );
  }
  async inbox(session: AccountSession, now: number) {
    return Promise.all(
      (await this.uow.repos.shares.inbox(session.accountId, session.email, now)).map(async (s) => {
        const owner = await this.uow.repos.accounts.findById(s.owner_id);
        return {
          ...this.public(s),
          owner: owner ? { name: owner.display_name, email: owner.email } : null,
        };
      }),
    );
  }
  async challenge(id: string, session: AccountSession | null, ip: string, now: number) {
    await this.rate.consume(`share-challenge:${ip}`, 60, 60_000, now);
    const s = this.active(await this.uow.repos.shares.find(id), now);
    if (s.target_email && s.target_email !== session?.email) throw notFound('share_unavailable');
    const own = session?.accountId === s.owner_id;
    const joined =
      session && !own
        ? await this.uow.repos.shares.forAccount(s.vault_id, session.accountId, now)
        : null;
    return {
      salt: s.salt,
      role: s.role,
      requiresAccount: s.role === 'editor' || Boolean(s.target_email),
      own,
      ...(joined ? { joinedVault: s.vault_id } : {}),
    };
  }
  async accept(
    id: string,
    proof: string,
    session: AccountSession | null,
    label: string,
    ip: string,
    now: number,
    resume?: string,
  ) {
    await this.rate.consume(`share-accept-ip:${ip}`, 20, 60_000, now);
    await this.rate.consume(`share-accept:${id}`, 30, 60_000, now);
    let replaced = null as string | null;
    const accepted = await this.uow.transaction(async (r) => {
      const initial = this.active(await r.shares.find(id), now);
      if (!(await r.vaults.lockUsage(initial.vault_id))) throw notFound('share_unavailable');
      const s = this.active(await r.shares.find(id, true), now);
      if (s.target_email && s.target_email !== session?.email) throw notFound('share_unavailable');
      if (session?.accountId === s.owner_id) throw forbidden('share_own');
      if (session && (await r.shares.blocked(id, session.accountId)))
        throw forbidden('share_access_denied');
      if (s.role === 'editor' && !session) throw unauthorized();
      if (!equalHex(s.proof_hash, sha256(proof))) throw forbidden('share_password');
      await this.regions.assertVault(s.vault_id, ip);
      if (resume) {
        const [deviceId, secret] = resume.split('.');
        const binding = deviceId ? await r.shares.device(deviceId) : null;
        const device = deviceId ? await r.devices.credentials(s.vault_id, deviceId) : null;
        if (
          binding?.share_id === id &&
          binding.account_id === (session?.accountId ?? null) &&
          device &&
          !device.revoked &&
          secret &&
          equalHex(device.token_hash, sha256(secret))
        ) {
          return {
            shareId: id,
            vaultId: s.vault_id,
            role: s.role,
            deviceId: deviceId!,
            token: secret,
            wrappedKey: s.wrapped_key,
            salt: s.salt,
            guest: !session,
          };
        }
      }
      const plan = await this.plans.effectiveFor(r, s.owner_id, now);
      const admission = admitGuest(
        await r.devices.activeSeats(s.vault_id, now),
        plan.limits,
        session?.accountId ?? null,
      );
      if (!admission.ok) throw paymentRequired(admission.code, { limit: admission.limit });
      if (admission.reclaim && session) {
        await r.devices.revokeLeastRecentOfAccount(s.vault_id, session.accountId, now);
        replaced = s.vault_id;
      }
      const deviceId = randomUUID(),
        secret = secretToken();
      await r.devices.create(deviceId, s.vault_id, sha256(secret), label, now);
      await r.shares.bindDevice(deviceId, id, session?.accountId ?? null);
      if (session) await r.shares.join(id, session.accountId, now);
      return {
        shareId: id,
        vaultId: s.vault_id,
        role: s.role,
        deviceId,
        token: secret,
        wrappedKey: s.wrapped_key,
        salt: s.salt,
        guest: !session,
      };
    });
    if (replaced) this.onAccessChange(replaced);
    return accepted;
  }
  async revoke(session: AccountSession, id: string) {
    const vaultId = await this.uow.transaction(async (r) => {
      const s = await r.shares.find(id, true);
      if (!s) throw notFound();
      await this.owner(r, session, s.vault_id);
      await r.shares.revoke(id);
      return s.vault_id;
    });
    this.onAccessChange(vaultId);
  }
  async remove(session: AccountSession, id: string, account: string) {
    const vaultId = await this.uow.transaction(async (r) => {
      const s = await r.shares.find(id, true);
      if (!s) throw notFound();
      await this.owner(r, session, s.vault_id);
      await r.shares.removeMember(id, account);
      if (s.target_email) await r.shares.revoke(id);
      return s.vault_id;
    });
    this.onAccessChange(vaultId);
  }
  async presence(deviceId: string, vaultId: string): Promise<LiveIdentity> {
    const r = this.uow.repos;
    const binding = await r.shares.device(deviceId);
    let role: LiveIdentity['role'] = 'owner';
    let accountId: string | null;
    if (binding?.share_id) {
      role = (await r.shares.find(binding.share_id))?.role ?? 'viewer';
      accountId = binding.account_id;
    } else accountId = (await r.vaultOwners.accountIds(vaultId))[0] ?? null;
    const account = accountId ? await r.accounts.findById(accountId) : null;
    return {
      role,
      user: account ? sha256(`presence:${vaultId}:${account.id}`).slice(0, 24) : null,
      name: account?.display_name ?? '',
      avatar: account?.avatar ?? null,
    };
  }
  async entitlement(account: string, vault: string, now: number, shareId?: string) {
    const s = shareId
      ? await this.uow.repos.shares.find(shareId)
      : await this.uow.repos.shares.forAccount(vault, account, now);
    if (s && s.vault_id === vault && (s.revoked || s.expires_at <= now))
      throw forbidden('share_revoked');
    if (s && s.vault_id === vault && (await this.uow.repos.shares.blocked(s.id, account)))
      throw forbidden('share_revoked');
    if (s && (s.vault_id !== vault || !(await this.uow.repos.shares.member(s.id, account))))
      throw forbidden('share_access_denied');
    if (!s) throw forbidden('not_owner');
    return this.grant(s, account, now);
  }
  private async grant(s: ShareRow, account: string | null, now: number) {
    const r = this.uow.repos;
    const plan = await this.plans.effectiveFor(r, s.owner_id, now);
    const usage = await r.vaults.usage(await r.vaultOwners.listVaultIds(s.owner_id), now);
    const others = usage
      .filter((v) => v.id !== s.vault_id)
      .reduce((n, v) => n + v.op_bytes + v.blob_bytes, 0);
    const limits = { ...plan.limits, storageBytes: Math.max(0, plan.limits.storageBytes - others) };
    const expiresAt = Math.min(s.expires_at, now + ENTITLEMENT_TTL);
    return {
      token: signEntitlement(this.keys.privateKey, {
        v: 1,
        vault: s.vault_id,
        plan: plan.id,
        limits,
        iat: now,
        exp: expiresAt,
        share: s.id,
        actor: account,
      }),
      expiresAt,
      plan: this.plans.toPublic(plan),
      limits,
    };
  }
  async guestGrant(id: string, deviceId: string, secret: string, ip: string, now: number) {
    await this.rate.consume(`share-guest:${ip}`, 60, 60_000, now);
    const s = this.live(await this.uow.repos.shares.find(id), now);
    const binding = await this.uow.repos.shares.device(deviceId);
    const device = await this.uow.repos.devices.credentials(s.vault_id, deviceId);
    if (
      s.role !== 'viewer' ||
      s.target_email ||
      !binding ||
      binding.share_id !== id ||
      binding.account_id ||
      !device ||
      device.revoked ||
      !equalHex(device.token_hash, sha256(secret))
    )
      throw unauthorized();
    await this.regions.assertVault(s.vault_id, ip);
    return this.grant(s, null, now);
  }
  async authorizeDevice(
    deviceId: string,
    claims: Entitlement,
    method: string,
    path: string,
    ip: string,
    now: number,
  ) {
    const binding = await this.uow.repos.shares.device(deviceId);
    if (!binding?.share_id) {
      if (claims.share) throw forbidden('share_access_denied');
      return;
    }
    const s = this.live(await this.uow.repos.shares.find(binding.share_id), now);
    if (claims.share !== s.id || claims.actor !== binding.account_id || s.vault_id !== claims.vault)
      throw forbidden('share_access_denied');
    if (binding.account_id) {
      if (!(await this.uow.repos.shares.member(s.id, binding.account_id)))
        throw forbidden('share_access_denied');
      await this.regions.assertAllowed(binding.account_id, 'login', ip);
    }
    const dataRead = method === 'GET' && /\/(ops|usage|blobs\/[a-f0-9]{64})$/.test(path);
    const dataWrite =
      s.role === 'editor' &&
      ((method === 'POST' && /\/(ops|blobs\/(retain|verify))$/.test(path)) ||
        ((method === 'PUT' || method === 'DELETE') && /\/blobs\/[a-f0-9]{64}$/.test(path)) ||
        ((method === 'POST' || method === 'PUT') &&
          /\/blobs\/[a-f0-9]{64}\/upload(\/[0-9a-f-]{36}\/(complete|parts\/\d{1,5}))?$/.test(
            path,
          )));
    if (!dataRead && !dataWrite) throw forbidden('share_read_only');
  }
}
