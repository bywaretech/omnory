import type { EntitledContext, VaultContext } from '../../core/context.ts';
import { badRequest } from '../../core/errors.ts';
import { readJson, sendJson, sendStream } from '../../core/http.ts';
import type { Params } from '../../core/router.ts';
import { BASE64, boundedInt, HEX64, requiredString } from '../../core/validation.ts';
import {
  MAX_OP_CIPHERTEXT,
  MAX_OPS_PER_PUSH,
  MAX_RETAIN_KEYS,
  MAX_UPLOAD_PARTS,
  PART_HASH_HEADER,
} from '../../domain/constants.ts';
import type { SyncService } from '../../services/sync/sync.service.ts';
import type { UploadService } from '../../services/sync/upload.service.ts';

export class SyncController {
  constructor(
    private readonly sync: SyncService,
    private readonly uploads: UploadService,
  ) {}

  join = async (ctx: EntitledContext, params: Params) => {
    const body = await readJson(ctx.req);
    const joined = await this.sync.join(
      params['vaultId']!,
      ctx.entitlement,
      {
        inviteId: requiredString(body['inviteId'], 36, 'inviteId'),
        secret: requiredString(body['secret'], 64, 'secret'),
        deviceName: requiredString(body['deviceName'], 80, 'deviceName'),
      },
      ctx.ip,
      ctx.now,
    );
    sendJson(ctx.res, 201, joined);
  };

  recover = async (ctx: EntitledContext, params: Params) => {
    const body = await readJson(ctx.req);
    const deviceName = requiredString(body['deviceName'], 80, 'deviceName');
    sendJson(
      ctx.res,
      201,
      await this.sync.recover(params['vaultId']!, ctx.entitlement, deviceName, ctx.ip, ctx.now),
    );
  };

  invite = async (ctx: VaultContext) => {
    sendJson(ctx.res, 201, await this.sync.invite(ctx.vault, ctx.now));
  };

  devices = async (ctx: VaultContext) => {
    sendJson(ctx.res, 200, await this.sync.devices(ctx.vault));
  };

  revoke = async (ctx: VaultContext, params: Params) => {
    await this.sync.revoke(ctx.vault, params['deviceId']!);
    sendJson(ctx.res, 204);
  };

  usage = async (ctx: VaultContext) => {
    sendJson(ctx.res, 200, await this.sync.usage(ctx.vault, ctx.now));
  };

  push = async (ctx: VaultContext) => {
    const body = await readJson(ctx.req);
    const ops = body['ops'];
    if (!Array.isArray(ops) || ops.length > MAX_OPS_PER_PUSH) throw badRequest('invalid_ops');
    const clean = ops.map((op: unknown) => {
      const o = (op ?? {}) as Record<string, unknown>;
      const key = requiredString(o['key'], 64, 'key');
      const ct = requiredString(o['ct'], MAX_OP_CIPHERTEXT, 'ct');
      if (!HEX64.test(key) || !BASE64.test(ct)) throw badRequest('invalid_op');
      const base = o['base'];
      if (base === undefined) return { key, ct };
      if (typeof base !== 'number' || !Number.isSafeInteger(base) || base < 0)
        throw badRequest('invalid_op');
      return { key, ct, base };
    });
    sendJson(ctx.res, 200, { cursor: await this.sync.push(ctx.vault, clean) });
  };

  pull = async (ctx: VaultContext) => {
    const since = boundedInt(ctx.url.searchParams.get('since'), 0, 0, Number.MAX_SAFE_INTEGER);
    const limit = boundedInt(ctx.url.searchParams.get('limit'), 500, 1, 1000);
    sendJson(ctx.res, 200, await this.sync.pull(ctx.vault, since, limit));
  };

  putBlob = async (ctx: VaultContext, params: Params) => {
    const size = Number(ctx.req.headers['content-length']);
    await this.sync.putBlob(ctx.vault, params['key']!, ctx.req, size, ctx.now);
    sendJson(ctx.res, 204);
  };

  beginUpload = async (ctx: VaultContext, params: Params) => {
    const body = await readJson(ctx.req);
    const begun = await this.uploads.begin(
      ctx.vault,
      params['key']!,
      Number(body['size']),
      body['restart'] === true,
      ctx.now,
    );
    sendJson(ctx.res, 200, begun);
  };

  putPart = async (ctx: VaultContext, params: Params) => {
    const sha256 = ctx.req.headers[PART_HASH_HEADER];
    if (typeof sha256 !== 'string' || !HEX64.test(sha256)) throw badRequest('invalid_checksum');
    await this.uploads.putPart(
      ctx.vault,
      params['key']!,
      params['uploadId']!,
      Number(params['part']),
      { body: ctx.req, length: Number(ctx.req.headers['content-length']), sha256 },
      ctx.now,
    );
    sendJson(ctx.res, 204);
  };

  completeUpload = async (ctx: VaultContext, params: Params) => {
    const parts = (await readJson(ctx.req))['parts'];
    if (
      !Array.isArray(parts) ||
      parts.length === 0 ||
      parts.length > MAX_UPLOAD_PARTS ||
      !parts.every((p): p is string => typeof p === 'string' && HEX64.test(p))
    )
      throw badRequest('invalid_parts');
    await this.uploads.complete(ctx.vault, params['key']!, params['uploadId']!, parts, ctx.now);
    sendJson(ctx.res, 204);
  };

  getBlob = async (ctx: VaultContext, params: Params) => {
    const object = await this.sync.getBlob(ctx.vault, params['key']!);
    await sendStream(ctx.res, object.body, object.size);
  };

  deleteBlob = async (ctx: VaultContext, params: Params) => {
    await this.sync.deleteBlob(ctx.vault, params['key']!, ctx.now);
    sendJson(ctx.res, 204);
  };

  verify = async (ctx: VaultContext) => {
    const body = await readJson(ctx.req);
    const keys = body['keys'];
    if (
      !Array.isArray(keys) ||
      keys.length > MAX_RETAIN_KEYS ||
      !keys.every((k): k is string => typeof k === 'string' && HEX64.test(k))
    )
      throw badRequest('invalid_keys');
    sendJson(ctx.res, 200, { missing: await this.sync.verifyBlobs(ctx.vault, keys) });
  };

  retain = async (ctx: VaultContext) => {
    const body = await readJson(ctx.req);
    const keys = body['keys'];
    if (
      !Array.isArray(keys) ||
      keys.length > MAX_RETAIN_KEYS ||
      !keys.every((k): k is string => typeof k === 'string' && HEX64.test(k))
    )
      throw badRequest('invalid_keys');
    sendJson(ctx.res, 200, await this.sync.retain(ctx.vault, keys, ctx.now));
  };
}
