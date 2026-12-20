import type { RequestContext } from '../../core/context.ts';
import type { Route } from '../../core/router.ts';
import type { Controllers } from '../../container.ts';
import type { Guards } from '../../middleware/auth/auth.guard.ts';

export function billingRoutes(c: Controllers, guard: Guards): Route<RequestContext>[] {
  const b = c.billing;
  return [
    {
      method: 'POST',
      path: '/v1/billing/checkout',
      name: 'billing.checkout',
      handler: guard.session(b.checkout),
    },
    {
      method: 'POST',
      path: '/v1/billing/portal',
      name: 'billing.portal',
      handler: guard.session(b.portal),
    },
    {
      method: 'POST',
      path: '/v1/billing/webhook/:provider',
      name: 'billing.webhook',
      handler: b.webhook,
    },
  ];
}
