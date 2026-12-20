import type { RequestContext } from '../../core/context.ts';
import type { Route } from '../../core/router.ts';
import type { Controllers } from '../../container.ts';
import type { Guards } from '../../middleware/auth/auth.guard.ts';
export function shareRoutes(c: Controllers, g: Guards): Route<RequestContext>[] {
  const s = c.share;
  return [
    {
      method: 'POST',
      path: '/v1/account/vaults/:vaultId/shares',
      name: 'share.create',
      handler: g.session(s.create),
    },
    {
      method: 'GET',
      path: '/v1/account/vaults/:vaultId/shares',
      name: 'share.list',
      handler: g.session(s.list),
    },
    { method: 'GET', path: '/v1/account/shared', name: 'share.inbox', handler: g.session(s.inbox) },
    {
      method: 'POST',
      path: '/v1/shares/:shareId/challenge',
      name: 'share.challenge',
      handler: s.challenge,
    },
    { method: 'POST', path: '/v1/shares/:shareId/accept', name: 'share.accept', handler: s.accept },
    { method: 'POST', path: '/v1/shares/:shareId/guest', name: 'share.guest', handler: s.guest },
    {
      method: 'DELETE',
      path: '/v1/shares/:shareId',
      name: 'share.revoke',
      handler: g.session(s.revoke),
    },
    {
      method: 'DELETE',
      path: '/v1/shares/:shareId/members/:accountId',
      name: 'share.member.remove',
      handler: g.session(s.remove),
    },
  ];
}
