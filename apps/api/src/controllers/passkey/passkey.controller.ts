import type { RequestContext, SessionContext } from '../../core/context.ts';
import { readJson, sendJson } from '../../core/http.ts';
import type { Params } from '../../core/router.ts';
import { optionalString } from '../../core/validation.ts';
import type { AccountService } from '../../services/account/account.service.ts';
import type { PasskeyService } from '../../services/passkey/passkey.service.ts';

const idOf = (value: unknown) =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,1024}$/.test(value) ? value : '';
const challengeOf = (value: unknown) =>
  typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value) ? value : '';

export class PasskeyController {
  constructor(
    private readonly passkeys: PasskeyService,
    private readonly accounts: AccountService,
  ) {}

  list = async (ctx: SessionContext) => {
    sendJson(ctx.res, 200, { passkeys: await this.passkeys.list(ctx.session) });
  };

  registrationOptions = async (ctx: SessionContext) => {
    sendJson(ctx.res, 200, await this.passkeys.registrationOptions(ctx.session, ctx.now));
  };

  register = async (ctx: SessionContext) => {
    const body = await readJson(ctx.req, 64_000);
    sendJson(
      ctx.res,
      201,
      await this.passkeys.register(
        ctx.session,
        challengeOf(body['challengeId']),
        body['response'],
        body['name'],
        ctx.now,
      ),
    );
  };

  rename = async (ctx: SessionContext, params: Params) => {
    const body = await readJson(ctx.req);
    await this.passkeys.rename(ctx.session, idOf(params['id']), body['name']);
    sendJson(ctx.res, 204);
  };

  remove = async (ctx: SessionContext, params: Params) => {
    await this.passkeys.remove(ctx.session, idOf(params['id']));
    sendJson(ctx.res, 204);
  };

  loginOptions = async (ctx: RequestContext) => {
    sendJson(ctx.res, 200, await this.passkeys.loginOptions(ctx.ip, ctx.now));
  };

  login = async (ctx: RequestContext) => {
    const body = await readJson(ctx.req, 64_000);
    const session = await this.passkeys.login(
      challengeOf(body['challengeId']),
      body['response'],
      optionalString(body['label'], 80) ?? 'Omnory',
      ctx.ip,
      ctx.now,
    );
    sendJson(ctx.res, 200, {
      token: session.token,
      expiresAt: session.expiresAt,
      account: await this.accounts.summary(session.accountId, ctx.now),
    });
  };
}
