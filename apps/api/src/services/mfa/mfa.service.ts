import { randomBytes } from 'node:crypto';
import { hmacHex, openSecret, readToken, sealSecret, signToken } from '../../core/crypto.ts';
import { badRequest, conflict, unauthorized } from '../../core/errors.ts';
import { base32Encode, matchTotp, newTotpSecret, otpauthUri } from '../../core/totp.ts';
import { MFA_TICKET_TTL, RECOVERY_CODE_COUNT } from '../../domain/constants.ts';
import type { AccountSession } from '../../domain/types.ts';
import type { Repositories, UnitOfWork } from '../../repositories/index.ts';
import type { AuthService } from '../auth/auth.service.ts';
import type { RateLimitService } from '../rate-limit/rate-limit.service.ts';

const SECRET_PURPOSE = 'totp';
const TICKET_PURPOSE = 'mfa-ticket';

interface Ticket {
  a: string;
  l: string;
  exp: number;
}

const normalizeRecovery = (code: string) => code.replace(/[\s-]/g, '').toUpperCase();

export class MfaService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly auth: AuthService,
    private readonly rateLimits: RateLimitService,
    private readonly secret: Buffer,
    private readonly previousSecret: Buffer | null = null,
  ) {}

  private open(sealed: string): { value: string; stale: boolean } {
    try {
      return { value: openSecret(this.secret, SECRET_PURPOSE, sealed), stale: false };
    } catch (error) {
      if (!this.previousSecret) throw error;
      return { value: openSecret(this.previousSecret, SECRET_PURPOSE, sealed), stale: true };
    }
  }

  ticket(accountId: string, label: string, now: number) {
    const expiresAt = now + MFA_TICKET_TTL;
    return {
      ticket: signToken(this.secret, TICKET_PURPOSE, { a: accountId, l: label, exp: expiresAt }),
      expiresAt,
    };
  }

  async status(accountId: string) {
    const state = await this.uow.repos.mfa.state(accountId);
    return {
      enabled: Boolean(state?.totp_enabled_at),
      recoveryCodesLeft: state?.totp_enabled_at
        ? await this.uow.repos.recoveryCodes.remaining(accountId)
        : 0,
    };
  }

  async setup(session: AccountSession) {
    const state = await this.uow.repos.mfa.state(session.accountId);
    if (state?.totp_enabled_at) throw conflict('mfa_enabled');
    const secret = newTotpSecret();
    await this.uow.repos.mfa.setPending(
      session.accountId,
      sealSecret(this.secret, SECRET_PURPOSE, secret),
    );
    return { secret, uri: otpauthUri(secret, session.email) };
  }

  async enable(session: AccountSession, code: string, now: number) {
    await this.rateLimits.consume(`mfa:${session.accountId}`, 10, 10 * 60_000, now);
    return this.uow.transaction(async (r) => {
      const state = await r.mfa.stateForUpdate(session.accountId);
      if (state?.totp_enabled_at) throw conflict('mfa_enabled');
      if (!state?.totp_pending) throw badRequest('mfa_not_started');
      const secret = this.open(state.totp_pending).value;
      const step = matchTotp(secret, code, now);
      if (step === null) throw badRequest('invalid_mfa_code');
      await r.mfa.enable(
        session.accountId,
        sealSecret(this.secret, SECRET_PURPOSE, secret),
        step,
        now,
      );
      const codes = Array.from({ length: RECOVERY_CODE_COUNT }, () => {
        const raw = base32Encode(randomBytes(5));
        return `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
      });
      await r.recoveryCodes.replace(
        session.accountId,
        codes.map((c) => this.recoveryHash(session.accountId, c)),
      );
      return { recoveryCodes: codes };
    });
  }

  async disable(session: AccountSession, code: string, now: number): Promise<void> {
    await this.rateLimits.consume(`mfa:${session.accountId}`, 10, 10 * 60_000, now);
    await this.uow.transaction(async (r) => {
      if (!(await this.verifySecondFactor(r, session.accountId, code, now)))
        throw badRequest('invalid_mfa_code');
      await r.mfa.disable(session.accountId);
      await r.recoveryCodes.clear(session.accountId);
    });
  }

  async completeLogin(ticketToken: string, code: string, ip: string, now: number) {
    const ticket = readToken<Ticket>(this.secret, TICKET_PURPOSE, ticketToken);
    if (!ticket || ticket.exp <= now) throw unauthorized();
    await this.rateLimits.consume(`mfa-ip:${ip}`, 30, 60_000, now);
    await this.rateLimits.consume(`mfa:${ticket.a}`, 10, 10 * 60_000, now);
    const session = await this.uow.transaction(async (r) => {
      if (!(await this.verifySecondFactor(r, ticket.a, code, now))) return null;
      return this.auth.createSession(r, ticket.a, ticket.l, now, ip);
    });
    if (!session) throw badRequest('invalid_mfa_code');
    return session;
  }

  private recoveryHash(accountId: string, code: string, secret = this.secret): string {
    return hmacHex(secret, `recovery:${accountId}:${normalizeRecovery(code)}`);
  }

  private async verifySecondFactor(
    r: Repositories,
    accountId: string,
    code: string,
    now: number,
  ): Promise<boolean> {
    const state = await r.mfa.stateForUpdate(accountId);
    if (!state?.totp_enabled_at || !state.totp_secret) return false;
    if (/^\d{6}$/.test(code)) {
      const opened = this.open(state.totp_secret);
      const step = matchTotp(opened.value, code, now);
      if (step === null || step <= (state.totp_last_step ?? -1)) return false;
      await r.mfa.recordStep(accountId, step);
      if (opened.stale)
        await r.mfa.reseal(accountId, sealSecret(this.secret, SECRET_PURPOSE, opened.value));
      return true;
    }
    if (await r.recoveryCodes.use(accountId, this.recoveryHash(accountId, code), now)) return true;
    return this.previousSecret
      ? r.recoveryCodes.use(accountId, this.recoveryHash(accountId, code, this.previousSecret), now)
      : false;
  }
}
