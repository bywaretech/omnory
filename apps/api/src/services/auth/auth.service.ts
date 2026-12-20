import type { Profile } from '../../core/account-settings.ts';
import type { RegionService } from '../account/region.service.ts';
import { randomUUID } from 'node:crypto';
import { equalHex, hmacHex, loginCode, secretToken, sha256 } from '../../core/crypto.ts';
import { badRequest, unauthorized, unavailable } from '../../core/errors.ts';
import type { Credentials } from '../../core/http.ts';
import type { Metrics } from '../../core/metrics.ts';
import {
  CODE_TTL,
  MAX_CODE_ATTEMPTS,
  SESSION_TOUCH_INTERVAL,
  SESSION_TTL,
} from '../../domain/constants.ts';
import type { AccountSession } from '../../domain/types.ts';
import type { Mailer } from '../../infra/mail/mailer.ts';
import { loginCodeMail } from '../../infra/mail/templates/login-code.template.ts';
import type { Repositories, UnitOfWork } from '../../repositories/index.ts';
import type { ChallengeService } from '../challenge/challenge.service.ts';
import type { RateLimitService } from '../rate-limit/rate-limit.service.ts';

export class AuthService {
  private sendMs = 150;

  constructor(
    private readonly uow: UnitOfWork,
    private readonly mailer: Mailer,
    private readonly rateLimits: RateLimitService,
    private readonly secret: Buffer,
    private readonly metrics: Metrics,
    private readonly challenges: ChallengeService,
    private readonly regions: RegionService,
  ) {}

  async createSession(r: Repositories, accountId: string, label: string, now: number, ip: string) {
    const account = await r.accounts.findById(accountId);
    this.regions.assertCountry(account?.login_countries ?? [], 'login', ip);
    const sessionId = randomUUID();
    const secret = secretToken();
    await r.sessions.create({
      id: sessionId,
      accountId,
      tokenHash: sha256(secret),
      label,
      now,
      expiresAt: now + SESSION_TTL,
    });
    this.metrics.inc('auth_logins_total');
    return { token: `${sessionId}.${secret}`, expiresAt: now + SESSION_TTL, accountId };
  }

  private hash(email: string, code: string): string {
    return hmacHex(this.secret, `${email}:${code}`);
  }

  async requestCode(
    email: string,
    locale: string,
    proof: { challenge: unknown; nonce: unknown },
    ip: string,
    now: number,
    mode: 'signin' | 'signup' = 'signup',
  ): Promise<void> {
    await this.challenges.verify(proof.challenge, proof.nonce, now);
    await this.rateLimits.consume(`code-ip:${ip}`, 10, 60_000, now);
    await this.rateLimits.consume(`code-email:${sha256(email)}`, 5, 10 * 60_000, now);
    if (mode === 'signin' && !(await this.uow.repos.accounts.findByEmail(email))) {
      this.metrics.inc('auth_codes_suppressed_total');
      await new Promise((resolve) =>
        setTimeout(resolve, this.sendMs * (0.9 + Math.random() * 0.2)),
      );
      return;
    }
    const code = loginCode();
    await this.uow.transaction((r) =>
      r.loginCodes.replace(randomUUID(), email, this.hash(email, code), now, now + CODE_TTL),
    );
    const started = performance.now();
    try {
      await this.mailer.send(loginCodeMail(email, code, locale));
    } catch {
      throw unavailable('mail_unavailable');
    }
    this.sendMs = this.sendMs * 0.8 + (performance.now() - started) * 0.2;
    this.metrics.inc('auth_codes_sent_total');
  }

  async verify(
    email: string,
    code: string,
    label: string,
    ip: string,
    now: number,
    profile?: Profile,
  ): Promise<
    | { kind: 'session'; token: string; expiresAt: number; accountId: string }
    | { kind: 'mfa'; accountId: string }
  > {
    await this.rateLimits.consume(`verify-ip:${ip}`, 30, 60_000, now);
    await this.rateLimits.consume(`verify-email:${sha256(email)}`, 15, 10 * 60_000, now);
    const result = await this.uow.transaction(async (r) => {
      const row = await r.loginCodes.latestForUpdate(email);
      if (!row) return null;
      const valid =
        row.expires_at > now &&
        row.attempts < MAX_CODE_ATTEMPTS &&
        /^\d{6}$/.test(code) &&
        equalHex(row.code_hash, this.hash(email, code));
      if (!valid) {
        await r.loginCodes.recordAttempt(row.id);
        return null;
      }
      await r.loginCodes.deleteForEmail(email);
      const existing = await r.accounts.findByEmail(email);
      const account = existing ?? (await r.accounts.create(randomUUID(), email, now));
      if (!existing && profile) await r.accounts.updateProfile(account.id, profile);
      this.regions.assertCountry(account.login_countries, 'login', ip);
      if ((await r.mfa.state(account.id))?.totp_enabled_at)
        return { kind: 'mfa' as const, accountId: account.id };
      return {
        kind: 'session' as const,
        ...(await this.createSession(r, account.id, label, now, ip)),
      };
    });
    if (!result) throw badRequest('invalid_code');
    return result;
  }

  async authenticate(credentials: Credentials | null, now: number): Promise<AccountSession> {
    if (!credentials) throw unauthorized();
    const sessions = this.uow.repos.sessions;
    const row = await sessions.find(credentials.id);
    if (!row || row.expires_at <= now || !equalHex(row.token_hash, sha256(credentials.secret)))
      throw unauthorized();
    await this.rateLimits.throttle(`session:${credentials.id}`, 300, 60_000, now);
    if (now - row.last_used_at > SESSION_TOUCH_INTERVAL)
      await sessions.touch(credentials.id, now, now + SESSION_TTL);
    return { accountId: row.account_id, sessionId: credentials.id, email: row.email };
  }

  logout(session: AccountSession): Promise<void> {
    return this.uow.repos.sessions.delete(session.sessionId);
  }

  async sessions(session: AccountSession, now: number) {
    const rows = await this.uow.repos.sessions.listActive(session.accountId, now);
    return rows.map(({ id, ...rest }) => ({ ...rest, current: id === session.sessionId }));
  }

  revokeOthers(session: AccountSession): Promise<number> {
    return this.uow.repos.sessions.deleteOthers(session.accountId, session.sessionId);
  }
}
