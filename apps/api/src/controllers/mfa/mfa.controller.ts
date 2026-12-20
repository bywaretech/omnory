import type { SessionContext } from '../../core/context.ts';
import { readJson, sendJson } from '../../core/http.ts';
import type { MfaService } from '../../services/mfa/mfa.service.ts';

const codeOf = (body: Record<string, unknown>) =>
  typeof body['code'] === 'string' ? body['code'].trim().slice(0, 16) : '';

export class MfaController {
  constructor(private readonly mfa: MfaService) {}

  status = async (ctx: SessionContext) => {
    sendJson(ctx.res, 200, await this.mfa.status(ctx.session.accountId));
  };

  setup = async (ctx: SessionContext) => {
    sendJson(ctx.res, 200, await this.mfa.setup(ctx.session));
  };

  enable = async (ctx: SessionContext) => {
    sendJson(
      ctx.res,
      200,
      await this.mfa.enable(ctx.session, codeOf(await readJson(ctx.req)), ctx.now),
    );
  };

  disable = async (ctx: SessionContext) => {
    await this.mfa.disable(ctx.session, codeOf(await readJson(ctx.req)), ctx.now);
    sendJson(ctx.res, 204);
  };
}
