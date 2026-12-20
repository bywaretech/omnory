import type { Container } from '../container.ts';
import type { RequestContext } from '../core/context.ts';
import { Router } from '../core/router.ts';
import { accountRoutes } from './account/account.routes.ts';
import { authRoutes } from './auth/auth.routes.ts';
import { billingRoutes } from './billing/billing.routes.ts';
import { devRoutes } from './dev/dev.routes.ts';
import { healthRoutes } from './health/health.routes.ts';
import { mfaRoutes } from './mfa/mfa.routes.ts';
import { passkeyRoutes } from './passkey/passkey.routes.ts';
import { shareRoutes } from './share/share.routes.ts';
import { syncRoutes } from './sync/sync.routes.ts';

export function buildRouter(container: Container): Router<RequestContext> {
  const { controllers, guards, config } = container;
  const router = new Router<RequestContext>().add(
    ...healthRoutes(controllers, config.metricsToken),
    ...authRoutes(controllers, guards),
    ...accountRoutes(controllers, guards),
    ...mfaRoutes(controllers, guards),
    ...passkeyRoutes(controllers, guards),
    ...billingRoutes(controllers, guards),
    ...syncRoutes(controllers, guards),
    ...shareRoutes(controllers, guards),
  );
  if (config.devRoutes) router.add(...devRoutes(controllers));
  return router;
}
