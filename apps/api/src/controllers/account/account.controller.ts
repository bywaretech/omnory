import { profileInput, policyInput } from '../../core/account-settings.ts';
import type { RegionService } from '../../services/account/region.service.ts';
import type { SessionContext } from '../../core/context.ts';
import { readJson, sendJson } from '../../core/http.ts';
import type { Params } from '../../core/router.ts';
import { normalizeEmail, requiredString, uuid } from '../../core/validation.ts';
import type { AccountService } from '../../services/account/account.service.ts';
import type { VaultService } from '../../services/vault/vault.service.ts';

export class AccountController {
  constructor(
    private readonly accounts: AccountService,
    private readonly vaults: VaultService,
    private readonly regions: RegionService,
  ) {}

  profile = async (ctx: SessionContext) => {
    const body = await readJson(ctx.req, 200_000);
    sendJson(
      ctx.res,
      200,
      await this.accounts.updateProfile(ctx.session.accountId, profileInput(body), ctx.now),
    );
  };

  access = async (ctx: SessionContext) => {
    sendJson(ctx.res, 200, await this.regions.settings(ctx.session.accountId, ctx.ip));
  };

  updateAccess = async (ctx: SessionContext) => {
    const body = await readJson(ctx.req, 4096);
    sendJson(
      ctx.res,
      200,
      await this.regions.update(ctx.session.accountId, policyInput(body), ctx.ip),
    );
  };

  me = async (ctx: SessionContext) => {
    sendJson(ctx.res, 200, await this.accounts.summary(ctx.session.accountId, ctx.now));
  };

  exportData = async (ctx: SessionContext) => {
    await this.regions.assertAllowed(ctx.session.accountId, 'backup', ctx.ip);
    const data = await this.accounts.export(ctx.session, ctx.now);
    ctx.res.setHeader('content-disposition', 'attachment; filename="omnory-account.json"');
    sendJson(ctx.res, 200, data);
  };

  remove = async (ctx: SessionContext) => {
    const body = await readJson(ctx.req);
    await this.accounts.delete(ctx.session, normalizeEmail(body['confirm']), ctx.now);
    sendJson(ctx.res, 204);
  };

  createVault = async (ctx: SessionContext) => {
    const body = await readJson(ctx.req);
    const created = await this.vaults.create(
      ctx.session,
      requiredString(body['deviceName'], 80, 'deviceName'),
      ctx.now,
    );
    sendJson(ctx.res, 201, created);
  };

  removeVault = async (ctx: SessionContext, params: Params) => {
    await this.vaults.remove(ctx.session, params['vaultId']!, ctx.now);
    sendJson(ctx.res, 204);
  };

  entitlement = async (ctx: SessionContext) => {
    const body = await readJson(ctx.req);
    sendJson(
      ctx.res,
      200,
      await this.vaults.entitlement(
        ctx.session,
        uuid(body['vaultId'], 'vaultId'),
        ctx.now,
        body['shareId'] ? uuid(body['shareId'], 'shareId') : undefined,
      ),
    );
  };
}
