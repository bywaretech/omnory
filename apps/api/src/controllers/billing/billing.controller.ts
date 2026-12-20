import type { RequestContext, SessionContext } from '../../core/context.ts';
import { readBody, readJson, redirect, sendJson } from '../../core/http.ts';
import type { Params } from '../../core/router.ts';
import { normalizeEmail, requiredString } from '../../core/validation.ts';
import { WEBHOOK_BODY_LIMIT } from '../../domain/constants.ts';
import type { SubscriptionStatus } from '../../domain/plans.ts';
import { toStatus } from '../../infra/billing/billing.provider.ts';
import type { BillingService } from '../../services/billing/billing.service.ts';

export class BillingController {
  constructor(private readonly billing: BillingService) {}

  checkout = async (ctx: SessionContext) => {
    const body = await readJson(ctx.req);
    const result = await this.billing.checkout(
      ctx.session,
      requiredString(body['planId'], 32, 'planId'),
      this.billing.resolveReturnUrl(body['successUrl'], '/?billing=success'),
      this.billing.resolveReturnUrl(body['cancelUrl'], '/?billing=canceled'),
      ctx.now,
    );
    sendJson(ctx.res, 200, result);
  };

  portal = async (ctx: SessionContext) => {
    const body = await readJson(ctx.req);
    sendJson(
      ctx.res,
      200,
      await this.billing.portal(ctx.session, this.billing.resolveReturnUrl(body['returnUrl'], '/')),
    );
  };

  webhook = async (ctx: RequestContext, params: Params) => {
    const raw = await readBody(ctx.req, WEBHOOK_BODY_LIMIT);
    await this.billing.webhook(params['provider']!, raw, ctx.req.headers);
    sendJson(ctx.res, 200, { received: true });
  };

  completeFakeCheckout = async (ctx: RequestContext, params: Params) => {
    redirect(ctx.res, await this.billing.completeFakeCheckout(params['token']!, ctx.now));
  };

  setFakeStatus = async (ctx: RequestContext) => {
    const body = await readJson(ctx.req);
    const status: SubscriptionStatus = toStatus(body['status']);
    await this.billing.setFakeStatus(normalizeEmail(body['email']), status);
    sendJson(ctx.res, 204);
  };
}
