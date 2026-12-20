import type { RequestContext } from '../../core/context.ts';
import type { Route } from '../../core/router.ts';
import type { Controllers } from '../../container.ts';

export function devRoutes(c: Controllers): Route<RequestContext>[] {
  return [
    { method: 'GET', path: '/v1/dev/mailbox', name: 'dev.mailbox', handler: c.dev.mailbox },
    {
      method: 'GET',
      path: '/v1/dev/billing/checkout/:token',
      name: 'dev.billing.checkout',
      handler: c.billing.completeFakeCheckout,
    },
    {
      method: 'POST',
      path: '/v1/dev/billing/status',
      name: 'dev.billing.status',
      handler: c.billing.setFakeStatus,
    },
  ];
}
