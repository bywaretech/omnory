import { forbidden } from '../../core/errors.ts';
import type { ShareService } from '../../services/share/share.service.ts';
import type { RegionService } from '../../services/account/region.service.ts';
import type {
  EntitledContext,
  RequestContext,
  SessionContext,
  VaultContext,
} from '../../core/context.ts';
import { bearer } from '../../core/http.ts';
import type { Handler, Params } from '../../core/router.ts';
import { ENTITLEMENT_HEADER } from '../../domain/constants.ts';
import type { AuthService } from '../../services/auth/auth.service.ts';
import type { SyncService } from '../../services/sync/sync.service.ts';

type Guarded<C> = (ctx: C, params: Params) => Promise<void>;

export class Guards {
  constructor(
    private readonly auth: AuthService,
    private readonly sync: SyncService,
    private readonly regions: RegionService,
    private readonly sharing: ShareService,
  ) {}

  session(handler: Guarded<SessionContext>): Handler<RequestContext> {
    return async (ctx, params) => {
      const session = await this.auth.authenticate(bearer(ctx.req), ctx.now);
      await this.regions.assertAllowed(session.accountId, 'login', ctx.ip);
      return handler({ ...ctx, session }, params);
    };
  }

  entitlement(handler: Guarded<EntitledContext>): Handler<RequestContext> {
    return async (ctx, params) => {
      const entitlement = await this.sync.verifyEntitlement(
        this.header(ctx),
        params['vaultId']!,
        ctx.now,
      );
      if (entitlement.share) throw forbidden('share_access_denied');
      await this.regions.assertVault(params['vaultId']!, ctx.ip);
      return handler({ ...ctx, entitlement }, params);
    };
  }

  device(handler: Guarded<VaultContext>): Handler<RequestContext> {
    return async (ctx, params) => {
      const vaultId = params['vaultId']!;
      const entitlement = await this.sync.verifyEntitlement(this.header(ctx), vaultId, ctx.now);
      const deviceId = await this.sync.authenticateDevice(bearer(ctx.req), vaultId, ctx.now);
      await this.sharing.authorizeDevice(
        deviceId,
        entitlement,
        ctx.req.method ?? 'GET',
        ctx.url.pathname,
        ctx.ip,
        ctx.now,
      );
      if (ctx.req.method === 'GET') await this.regions.assertVault(vaultId, ctx.ip);
      return handler({ ...ctx, vault: { vaultId, deviceId, entitlement } }, params);
    };
  }

  private header(ctx: RequestContext): string | undefined {
    const value = ctx.req.headers[ENTITLEMENT_HEADER];
    return typeof value === 'string' ? value : undefined;
  }
}
