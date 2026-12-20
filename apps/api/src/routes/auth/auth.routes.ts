import type { RequestContext } from '../../core/context.ts';
import type { Route } from '../../core/router.ts';
import type { Controllers } from '../../container.ts';
import type { Guards } from '../../middleware/auth/auth.guard.ts';

export function authRoutes(c: Controllers, guard: Guards): Route<RequestContext>[] {
  const a = c.auth;
  return [
    { method: 'GET', path: '/v1/auth/challenge', name: 'auth.challenge', handler: a.challenge },
    { method: 'POST', path: '/v1/auth/code', name: 'auth.code', handler: a.requestCode },
    { method: 'POST', path: '/v1/auth/mfa', name: 'auth.mfa', handler: a.completeMfa },
    { method: 'POST', path: '/v1/auth/verify', name: 'auth.verify', handler: a.verify },
    {
      method: 'POST',
      path: '/v1/auth/logout',
      name: 'auth.logout',
      handler: guard.session(a.logout),
    },
    {
      method: 'GET',
      path: '/v1/auth/sessions',
      name: 'auth.sessions',
      handler: guard.session(a.sessions),
    },
    {
      method: 'DELETE',
      path: '/v1/auth/sessions',
      name: 'auth.sessions.revoke',
      handler: guard.session(a.revokeOthers),
    },
  ];
}
