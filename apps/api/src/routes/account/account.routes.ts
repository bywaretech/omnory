import type { RequestContext } from '../../core/context.ts';
import type { Route } from '../../core/router.ts';
import type { Controllers } from '../../container.ts';
import type { Guards } from '../../middleware/auth/auth.guard.ts';

export function accountRoutes(c: Controllers, guard: Guards): Route<RequestContext>[] {
  const a = c.account;
  return [
    {
      method: 'PUT',
      path: '/v1/account/profile',
      name: 'account.profile',
      handler: guard.session(a.profile),
    },
    {
      method: 'GET',
      path: '/v1/account/access',
      name: 'account.access',
      handler: guard.session(a.access),
    },
    {
      method: 'PUT',
      path: '/v1/account/access',
      name: 'account.access.update',
      handler: guard.session(a.updateAccess),
    },
    { method: 'GET', path: '/v1/account', name: 'account.me', handler: guard.session(a.me) },
    {
      method: 'DELETE',
      path: '/v1/account',
      name: 'account.delete',
      handler: guard.session(a.remove),
    },
    {
      method: 'GET',
      path: '/v1/account/export',
      name: 'account.export',
      handler: guard.session(a.exportData),
    },
    {
      method: 'POST',
      path: '/v1/account/vaults',
      name: 'account.vaults.create',
      handler: guard.session(a.createVault),
    },
    {
      method: 'DELETE',
      path: '/v1/account/vaults/:vaultId',
      name: 'account.vaults.delete',
      handler: guard.session(a.removeVault),
    },
    {
      method: 'POST',
      path: '/v1/account/entitlements',
      name: 'account.entitlements',
      handler: guard.session(a.entitlement),
    },
  ];
}
