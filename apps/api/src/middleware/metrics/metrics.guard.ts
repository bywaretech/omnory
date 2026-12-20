import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestContext } from '../../core/context.ts';
import { notFound, unauthorized } from '../../core/errors.ts';
import type { Handler } from '../../core/router.ts';

const digest = (value: string) => createHash('sha256').update(value).digest();

export function metricsToken(
  token: string | null,
  handler: Handler<RequestContext>,
): Handler<RequestContext> {
  return async (ctx, params) => {
    if (!token) throw notFound();
    const given = /^Bearer (.{16,256})$/.exec(String(ctx.req.headers.authorization ?? ''))?.[1];
    if (!given || !timingSafeEqual(digest(given), digest(token))) throw unauthorized();
    return handler(ctx, params);
  };
}
