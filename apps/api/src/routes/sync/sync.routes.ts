import type { RequestContext } from '../../core/context.ts';
import type { Route } from '../../core/router.ts';
import type { Controllers } from '../../container.ts';
import type { Guards } from '../../middleware/auth/auth.guard.ts';

const VAULT = '/v1/vaults/:vaultId';

export function syncRoutes(c: Controllers, guard: Guards): Route<RequestContext>[] {
  const s = c.sync;
  return [
    {
      method: 'POST',
      path: `${VAULT}/devices/recover`,
      name: 'sync.recover',
      handler: guard.entitlement(s.recover),
    },
    {
      method: 'POST',
      path: `${VAULT}/devices`,
      name: 'sync.join',
      handler: guard.entitlement(s.join),
    },
    {
      method: 'GET',
      path: `${VAULT}/devices`,
      name: 'sync.devices',
      handler: guard.device(s.devices),
    },
    {
      method: 'DELETE',
      path: `${VAULT}/devices/:deviceId`,
      name: 'sync.revoke',
      handler: guard.device(s.revoke),
    },
    {
      method: 'POST',
      path: `${VAULT}/invites`,
      name: 'sync.invite',
      handler: guard.device(s.invite),
    },
    { method: 'GET', path: `${VAULT}/usage`, name: 'sync.usage', handler: guard.device(s.usage) },
    { method: 'POST', path: `${VAULT}/ops`, name: 'sync.push', handler: guard.device(s.push) },
    { method: 'GET', path: `${VAULT}/ops`, name: 'sync.pull', handler: guard.device(s.pull) },
    {
      method: 'POST',
      path: `${VAULT}/blobs/verify`,
      name: 'sync.verify',
      handler: guard.device(s.verify),
    },
    {
      method: 'POST',
      path: `${VAULT}/blobs/retain`,
      name: 'sync.retain',
      handler: guard.device(s.retain),
    },
    {
      method: 'PUT',
      path: `${VAULT}/blobs/:key`,
      name: 'sync.blob.put',
      handler: guard.device(s.putBlob),
    },
    {
      method: 'POST',
      path: `${VAULT}/blobs/:key/upload`,
      name: 'sync.upload.begin',
      handler: guard.device(s.beginUpload),
    },
    {
      method: 'PUT',
      path: `${VAULT}/blobs/:key/upload/:uploadId/parts/:part`,
      name: 'sync.upload.part',
      handler: guard.device(s.putPart),
    },
    {
      method: 'POST',
      path: `${VAULT}/blobs/:key/upload/:uploadId/complete`,
      name: 'sync.upload.complete',
      handler: guard.device(s.completeUpload),
    },
    {
      method: 'GET',
      path: `${VAULT}/blobs/:key`,
      name: 'sync.blob.get',
      handler: guard.device(s.getBlob),
    },
    {
      method: 'DELETE',
      path: `${VAULT}/blobs/:key`,
      name: 'sync.blob.delete',
      handler: guard.device(s.deleteBlob),
    },
  ];
}
