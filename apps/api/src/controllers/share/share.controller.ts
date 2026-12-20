import type { RequestContext, SessionContext } from '../../core/context.ts';
import { bearer, readJson, sendJson } from '../../core/http.ts';
import { badRequest, unauthorized } from '../../core/errors.ts';
import type { Params } from '../../core/router.ts';
import { normalizeEmail, requiredString, uuid } from '../../core/validation.ts';
import type { AuthService } from '../../services/auth/auth.service.ts';
import type { ShareService } from '../../services/share/share.service.ts';
import type { RegionService } from '../../services/account/region.service.ts';
export class ShareController {
  constructor(
    private readonly shares: ShareService,
    private readonly auth: AuthService,
    private readonly regions: RegionService,
  ) {}
  private async session(ctx: RequestContext) {
    const credentials = bearer(ctx.req);
    if (!credentials) return null;
    const s = await this.auth.authenticate(credentials, ctx.now);
    await this.regions.assertAllowed(s.accountId, 'login', ctx.ip);
    return s;
  }
  create = async (ctx: SessionContext, p: Params) => {
    const b = await readJson(ctx.req, 4096);
    if (b['role'] !== 'viewer' && b['role'] !== 'editor') throw badRequest('invalid_share');
    const salt = requiredString(b['salt'], 24, 'salt'),
      proof = requiredString(b['proof'], 64, 'proof'),
      wrappedKey = requiredString(b['wrappedKey'], 120, 'wrappedKey');
    if (
      !/^[A-Za-z0-9+/]{22}==$/.test(salt) ||
      !/^[a-f0-9]{64}$/.test(proof) ||
      !/^[A-Za-z0-9+/]{98}==$/.test(wrappedKey)
    )
      throw badRequest('invalid_share');
    const expiresAt = b['expiresAt'];
    if (typeof expiresAt !== 'number' || !Number.isSafeInteger(expiresAt))
      throw badRequest('share_expiry');
    sendJson(
      ctx.res,
      201,
      await this.shares.create(
        ctx.session,
        uuid(p['vaultId'], 'vaultId'),
        {
          role: b['role'],
          email: b['email'] ? normalizeEmail(b['email']) : null,
          salt,
          proof,
          wrappedKey,
          expiresAt,
        },
        ctx.now,
      ),
    );
  };
  list = async (ctx: SessionContext, p: Params) =>
    sendJson(ctx.res, 200, {
      shares: await this.shares.list(ctx.session, uuid(p['vaultId'], 'vaultId')),
    });
  inbox = async (ctx: SessionContext) =>
    sendJson(ctx.res, 200, { shares: await this.shares.inbox(ctx.session, ctx.now) });
  challenge = async (ctx: RequestContext, p: Params) =>
    sendJson(
      ctx.res,
      200,
      await this.shares.challenge(
        uuid(p['shareId'], 'shareId'),
        await this.session(ctx),
        ctx.ip,
        ctx.now,
      ),
    );
  accept = async (ctx: RequestContext, p: Params) => {
    const b = await readJson(ctx.req, 1024);
    const proof = requiredString(b['proof'], 64, 'proof');
    if (!/^[a-f0-9]{64}$/.test(proof)) throw badRequest('invalid_share');
    sendJson(
      ctx.res,
      201,
      await this.shares.accept(
        uuid(p['shareId'], 'shareId'),
        proof,
        await this.session(ctx),
        requiredString(b['deviceName'], 80, 'deviceName'),
        ctx.ip,
        ctx.now,
        typeof b['resume'] === 'string' && b['resume'].length < 160 ? b['resume'] : undefined,
      ),
    );
  };
  revoke = async (ctx: SessionContext, p: Params) => {
    await this.shares.revoke(ctx.session, uuid(p['shareId'], 'shareId'));
    sendJson(ctx.res, 204);
  };
  remove = async (ctx: SessionContext, p: Params) => {
    await this.shares.remove(
      ctx.session,
      uuid(p['shareId'], 'shareId'),
      uuid(p['accountId'], 'accountId'),
    );
    sendJson(ctx.res, 204);
  };
  guest = async (ctx: RequestContext, p: Params) => {
    const c = bearer(ctx.req);
    if (!c) throw unauthorized();
    sendJson(
      ctx.res,
      200,
      await this.shares.guestGrant(uuid(p['shareId'], 'shareId'), c.id, c.secret, ctx.ip, ctx.now),
    );
  };
}
