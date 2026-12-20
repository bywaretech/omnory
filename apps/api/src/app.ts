import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Container } from './container.ts';
import type { RequestContext } from './core/context.ts';
import { AppError } from './core/errors.ts';
import { clientIp, sendJson } from './core/http.ts';
import { buildRouter } from './routes/index.ts';

const SECURITY_HEADERS: Record<string, string> = {
  'x-robots-tag': 'noindex, nofollow, noarchive, nosnippet, noimageindex',
  'x-content-type-options': 'nosniff',
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
};

function cors(req: IncomingMessage, res: ServerResponse, allowed: readonly string[]): void {
  const origin = req.headers.origin;
  if (!origin || !allowed.includes(origin)) return;
  res.setHeader('access-control-allow-origin', origin);
  res.setHeader('vary', 'origin');
  res.setHeader(
    'access-control-allow-headers',
    'authorization, content-type, x-omnory-entitlement, x-omnory-part-sha256',
  );
  res.setHeader('access-control-allow-methods', 'GET, POST, PUT, DELETE');
  res.setHeader('access-control-max-age', '600');
}

export function createApp(container: Container): Server {
  const { config, logger, metrics, clock } = container;
  const router = buildRouter(container);

  const server = createServer(async (req, res) => {
    const started = performance.now();
    const requestId = randomUUID();
    let route = 'unmatched';
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    res.setHeader('x-request-id', requestId);
    cors(req, res, config.allowedOrigins);
    try {
      if (req.method === 'OPTIONS') return sendJson(res, 204);
      const url = new URL(req.url ?? '/', 'http://localhost');
      const path = url.pathname.replace(/^\/api(?=\/)/, '');
      const matched = router.match(req.method ?? 'GET', path);
      if (!matched) throw new AppError(404, 'not_found');
      route = matched.route.name;
      const ctx: RequestContext = {
        req,
        res,
        url,
        ip: clientIp(req, config.trustProxy),
        now: clock(),
      };
      await matched.route.handler(ctx, matched.params);
    } catch (error) {
      const known = error instanceof AppError;
      const status = known ? error.status : 500;
      if (!known)
        logger.log('error', 'unhandled error', {
          requestId,
          route,
          error: (error as Error).name,
          ...(config.production ? {} : { message: (error as Error).message }),
        });
      if (status === 429 && known && typeof error.detail?.['retryAfter'] === 'number')
        res.setHeader('retry-after', String(error.detail['retryAfter']));
      if (!res.headersSent)
        sendJson(res, status, {
          error: known ? error.code : 'internal_error',
          ...(known ? error.detail : {}),
        });
      else res.destroy();
      if (!req.complete) req.resume();
    } finally {
      const ms = performance.now() - started;
      metrics.inc('http_requests_total', { route, status: res.statusCode });
      metrics.observe(route, ms);
      logger.log('info', 'request', {
        requestId,
        method: req.method,
        route,
        status: res.statusCode,
        ms: Math.round(ms),
      });
    }
  });
  container.live.gateway.attach(server);
  return server;
}
