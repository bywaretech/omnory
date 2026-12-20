import type { RequestContext } from '../../core/context.ts';
import type { Route } from '../../core/router.ts';
import type { Controllers } from '../../container.ts';
import type { Guards } from '../../middleware/auth/auth.guard.ts';

export function passkeyRoutes(c: Controllers, guard: Guards): Route<RequestContext>[] {
  const p = c.passkey;
  return [
    {
      method: 'POST',
      path: '/v1/auth/passkeys/login/options',
      name: 'passkey.login.options',
      handler: p.loginOptions,
    },
    { method: 'POST', path: '/v1/auth/passkeys/login', name: 'passkey.login', handler: p.login },
    {
      method: 'GET',
      path: '/v1/account/passkeys',
      name: 'passkey.list',
      handler: guard.session(p.list),
    },
    {
      method: 'POST',
      path: '/v1/account/passkeys/options',
      name: 'passkey.register.options',
      handler: guard.session(p.registrationOptions),
    },
    {
      method: 'POST',
      path: '/v1/account/passkeys',
      name: 'passkey.register',
      handler: guard.session(p.register),
    },
    {
      method: 'PUT',
      path: '/v1/account/passkeys/:id',
      name: 'passkey.rename',
      handler: guard.session(p.rename),
    },
    {
      method: 'DELETE',
      path: '/v1/account/passkeys/:id',
      name: 'passkey.remove',
      handler: guard.session(p.remove),
    },
  ];
}
