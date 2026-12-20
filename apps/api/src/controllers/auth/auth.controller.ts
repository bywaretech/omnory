import { profileInput } from '../../core/account-settings.ts';
import type { RequestContext, SessionContext } from '../../core/context.ts';
import { readJson, sendJson } from '../../core/http.ts';
import { normalizeEmail, optionalString } from '../../core/validation.ts';
import { CODE_TTL } from '../../domain/constants.ts';
import type { AccountService } from '../../services/account/account.service.ts';
import type { AuthService } from '../../services/auth/auth.service.ts';
import type { ChallengeService } from '../../services/challenge/challenge.service.ts';
import type { MfaService } from '../../services/mfa/mfa.service.ts';

export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly accounts: AccountService,
    private readonly challenges: ChallengeService,
    private readonly mfa: MfaService,
  ) {}

  challenge = async (ctx: RequestContext) => {
    sendJson(ctx.res, 200, this.challenges.issue(ctx.now));
  };

  requestCode = async (ctx: RequestContext) => {
    const body = await readJson(ctx.req);
    const email = normalizeEmail(body['email']);
    await this.auth.requestCode(
      email,
      optionalString(body['locale'], 10) ?? 'pt-BR',
      { challenge: body['challenge'], nonce: body['nonce'] },
      ctx.ip,
      ctx.now,
      body['mode'] === 'signin' ? 'signin' : 'signup',
    );
    sendJson(ctx.res, 202, { sent: true, expiresInSeconds: CODE_TTL / 1000 });
  };

  verify = async (ctx: RequestContext) => {
    const body = await readJson(ctx.req, 200_000);
    const email = normalizeEmail(body['email']);
    const code =
      typeof body['code'] === 'string' ? body['code'].replace(/\s/g, '').slice(0, 12) : '';
    const label = optionalString(body['label'], 80) ?? 'Omnory';
    const result = await this.auth.verify(
      email,
      code,
      label,
      ctx.ip,
      ctx.now,
      body['profile'] ? profileInput(body['profile']) : undefined,
    );
    if (result.kind === 'mfa') {
      sendJson(ctx.res, 200, {
        mfaRequired: true,
        ...this.mfa.ticket(result.accountId, label, ctx.now),
      });
      return;
    }
    sendJson(ctx.res, 200, {
      token: result.token,
      expiresAt: result.expiresAt,
      account: await this.accounts.summary(result.accountId, ctx.now),
    });
  };

  completeMfa = async (ctx: RequestContext) => {
    const body = await readJson(ctx.req);
    const ticket = typeof body['ticket'] === 'string' ? body['ticket'] : '';
    const code = typeof body['code'] === 'string' ? body['code'].trim().slice(0, 16) : '';
    const session = await this.mfa.completeLogin(ticket, code, ctx.ip, ctx.now);
    sendJson(ctx.res, 200, {
      token: session.token,
      expiresAt: session.expiresAt,
      account: await this.accounts.summary(session.accountId, ctx.now),
    });
  };

  logout = async (ctx: SessionContext) => {
    await this.auth.logout(ctx.session);
    sendJson(ctx.res, 204);
  };

  sessions = async (ctx: SessionContext) => {
    sendJson(ctx.res, 200, { sessions: await this.auth.sessions(ctx.session, ctx.now) });
  };

  revokeOthers = async (ctx: SessionContext) => {
    sendJson(ctx.res, 200, { revoked: await this.auth.revokeOthers(ctx.session) });
  };
}
