import type { RequestContext } from '../../core/context.ts';
import type { Route } from '../../core/router.ts';
import type { Controllers } from '../../container.ts';
import { metricsToken } from '../../middleware/metrics/metrics.guard.ts';

export function healthRoutes(c: Controllers, metrics: string | null): Route<RequestContext>[] {
  return [
    { method: 'GET', path: '/v1/health', name: 'health', handler: c.health.health },
    { method: 'GET', path: '/v1/plans', name: 'plans', handler: c.health.listPlans },
    {
      method: 'GET',
      path: '/metrics',
      name: 'metrics',
      handler: metricsToken(metrics, c.health.renderMetrics),
    },
  ];
}
