import type { RequestContext } from '../../core/context.ts';
import type { Route } from '../../core/router.ts';
import type { Controllers } from '../../container.ts';
import type { Guards } from '../../middleware/auth/auth.guard.ts';

export function mfaRoutes(c: Controllers, guard: Guards): Route<RequestContext>[] {
  const m = c.mfa;
  return [
    {
      method: 'GET',
      path: '/v1/account/mfa',
      name: 'mfa.status',
      handler: guard.session(m.status),
    },
    {
      method: 'POST',
      path: '/v1/account/mfa/setup',
      name: 'mfa.setup',
      handler: guard.session(m.setup),
    },
    {
      method: 'POST',
      path: '/v1/account/mfa/enable',
      name: 'mfa.enable',
      handler: guard.session(m.enable),
    },
    {
      method: 'POST',
      path: '/v1/account/mfa/disable',
      name: 'mfa.disable',
      handler: guard.session(m.disable),
    },
  ];
}
