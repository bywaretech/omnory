import {
  concatBytes,
  DecryptionError,
  deriveKek,
  fromUtf8,
  open,
  PASSWORD_KDF,
  type KdfParams,
  randomBytes,
  seal,
  sha256Hex,
  toBase64,
  fromBase64,
  utf8,
  wipe,
} from '@omnory/crypto';
import {
  assetIdsOf,
  type AssetMeta,
  assetMetaSchema,
  type Block,
  blockSchema,
  type Connector,
  connectorSchema,
  DomainError,
  type Placement,
  placementSchema,
  type Revision,
  revisionSchema,
  SCHEMA_VERSION,
  spaceIdSchema,
} from '@omnory/domain';
import type { Zippable } from 'fflate';
import { z } from 'zod/mini';
import { isSafeArchivePath } from './names';

export const BACKUP_FORMAT_VERSION = 2;
const MAGIC = utf8('OMNORYBK');
const MAX_ENTRY_BYTES = 1024 * 1024 * 1024;
const MAX_TOTAL_BYTES = 4 * 1024 * 1024 * 1024;
const MAX_ENTRIES = 200_000;

export interface BackupData {
  blocks: Block[];
  placements: Placement[];
  connectors: Connector[];
  revisions: Revision[];
  assets: { meta: AssetMeta; data: Uint8Array }[];
  meta: Record<string, unknown>;
  missingAssets?: string[];
  workspaces?: { id: string; name: string; data: BackupData }[];
}

const count = z.int().check(z.nonnegative());
const manifestSchema = z.object({
  format: z.literal('omnory.backup'),
  formatVersion: z.int().check(z.positive()),
  schemaVersion: z.int().check(z.positive()),
  createdAt: z.string(),
  counts: z.object({
    blocks: count,
    placements: count,
    connectors: count,
    revisions: count,
    assets: count,
    workspaces: z.optional(z.int().check(z.gte(1), z.lte(1000))),
  }),
  missingAssets: z.optional(z.array(z.uuid()).check(z.maxLength(MAX_ENTRIES))),
  workspaces: z.optional(
    z
      .array(
        z.object({
          id: spaceIdSchema,
          name: z.string().check(z.maxLength(240)),
          path: z.string().check(z.maxLength(512)),
        }),
      )
      .check(z.maxLength(999)),
  ),
  files: z.record(
    z.string(),
    z.object({ sha256: z.string().check(z.regex(/^[0-9a-f]{64}$/)), size: count }),
  ),
});

export type BackupManifest = z.infer<typeof manifestSchema>;

export async function createBackup(
  data: BackupData,
  options: { password?: string; kdf?: KdfParams; signal?: AbortSignal } = {},
): Promise<Uint8Array> {
  const files: Zippable = {};
  const index: BackupManifest['files'] = {};
  const put = async (path: string, bytes: Uint8Array, compress = true) => {
    if (options.signal?.aborted) throw new DOMException('aborted', 'AbortError');
    files[path] = [bytes, { level: compress ? 6 : 0 }];
    index[path] = { sha256: await sha256Hex(bytes), size: bytes.length };
  };
  const json = (value: unknown) => utf8(JSON.stringify(value));
  await put('data/blocks.json', json(data.blocks));
  await put('data/placements.json', json(data.placements));
  await put('data/connectors.json', json(data.connectors));
  await put('data/revisions.json', json(data.revisions));
  await put('data/assets.json', json(data.assets.map((a) => a.meta)));
  await put('data/meta.json', json(data.meta));
  for (const asset of data.assets) await put(`assets/${asset.meta.id}`, asset.data, false);
  const workspaces: NonNullable<BackupManifest['workspaces']> = [];
  if (data.workspaces) {
    if (
      data.workspaces.length > 999 ||
      new Set(data.workspaces.map((s) => s.id)).size !== data.workspaces.length
    )
      throw new DomainError('backup.invalid');
    for (const space of data.workspaces) {
      if (
        !spaceIdSchema.safeParse(space.id).success ||
        space.name.length > 240 ||
        space.data.workspaces
      )
        throw new DomainError('backup.invalid');
      const path = `workspaces/${space.id}.omnory`;
      await put(path, await createBackup(space.data, { signal: options.signal }), false);
      workspaces.push({ id: space.id, name: space.name, path });
    }
  }
  const manifest: BackupManifest = {
    format: 'omnory.backup',
    formatVersion: data.workspaces ? 2 : 1,
    schemaVersion: SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    counts: {
      blocks: data.blocks.length,
      placements: data.placements.length,
      connectors: data.connectors.length,
      revisions: data.revisions.length,
      assets: data.assets.length,
      ...(data.workspaces ? { workspaces: data.workspaces.length + 1 } : {}),
    },
    ...(data.missingAssets?.length ? { missingAssets: [...new Set(data.missingAssets)] } : {}),
    ...(data.workspaces ? { workspaces } : {}),
    files: index,
  };
  files['manifest.json'] = utf8(JSON.stringify(manifest, null, 2));
  const { zipSync } = await import('fflate');
  const zip = zipSync(files);
  return options.password
    ? encryptContainer(zip, options.password, options.kdf ?? PASSWORD_KDF)
    : zip;
}

async function encryptContainer(
  payload: Uint8Array,
  password: string,
  params: KdfParams,
): Promise<Uint8Array> {
  const salt = randomBytes(16);
  const key = await deriveKek(password, salt, params);
  try {
    const header = utf8(JSON.stringify({ v: 1, kdf: 'argon2id', params, salt: toBase64(salt) }));
    const length = new Uint8Array(4);
    new DataView(length.buffer).setUint32(0, header.length);
    return concatBytes(MAGIC, length, header, seal(key, payload, 'backup'));
  } finally {
    wipe(key);
  }
}

export function isEncryptedBackup(bytes: Uint8Array): boolean {
  return bytes.length > MAGIC.length && MAGIC.every((b, i) => bytes[i] === b);
}

async function decryptContainer(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLength = view.getUint32(MAGIC.length);
  if (headerLength > 4096) throw new DomainError('backup.invalid');
  const headerStart = MAGIC.length + 4;
  const header = z
    .object({
      v: z.literal(1),
      kdf: z.literal('argon2id'),
      params: z.object({
        memoryKiB: z.int().check(z.gte(8192), z.lte(1_048_576)),
        iterations: z.int().check(z.gte(1), z.lte(16)),
        parallelism: z.int().check(z.gte(1), z.lte(8)),
      }),
      salt: z.string().check(z.maxLength(64)),
    })
    .safeParse(JSON.parse(fromUtf8(bytes.subarray(headerStart, headerStart + headerLength))));
  if (!header.success) throw new DomainError('backup.invalid');
  const key = await deriveKek(password, fromBase64(header.data.salt), header.data.params);
  try {
    return open(key, bytes.subarray(headerStart + headerLength), 'backup');
  } catch (error) {
    if (error instanceof DecryptionError) throw new DomainError('vault.wrongPassword');
    throw error;
  } finally {
    wipe(key);
  }
}

export interface BackupInspection {
  manifest: BackupManifest;
  data: BackupData;
  totalBytes: number;
  encrypted: boolean;
}

export async function readBackup(bytes: Uint8Array, password?: string): Promise<BackupInspection> {
  return readBackupContainer(bytes, password, { depth: 0, bytes: 0, entries: 0 });
}
async function readBackupContainer(
  bytes: Uint8Array,
  password: string | undefined,
  budget: { depth: number; bytes: number; entries: number },
): Promise<BackupInspection> {
  const encrypted = isEncryptedBackup(bytes);
  if (encrypted && !password) throw new DomainError('backup.passwordRequired');
  const zip = encrypted ? await decryptContainer(bytes, password!) : bytes;
  let total = 0;
  let count = 0;
  let entries: Record<string, Uint8Array>;
  const { unzipSync } = await import('fflate');
  try {
    entries = unzipSync(zip, {
      filter: (file) => {
        count++;
        total += file.originalSize;
        budget.entries++;
        budget.bytes += file.originalSize;
        if (
          count > MAX_ENTRIES ||
          file.originalSize > MAX_ENTRY_BYTES ||
          total > MAX_TOTAL_BYTES ||
          budget.entries > MAX_ENTRIES ||
          budget.bytes > MAX_TOTAL_BYTES
        ) {
          throw new DomainError('backup.invalid', { reason: 'limits' });
        }
        if (!isSafeArchivePath(file.name))
          throw new DomainError('backup.invalid', { reason: 'path' });
        return true;
      },
    });
  } catch (error) {
    if (error instanceof DomainError) throw error;
    throw new DomainError('backup.invalid', undefined, { cause: error });
  }
  const manifestBytes = entries['manifest.json'];
  if (!manifestBytes) throw new DomainError('backup.invalid', { reason: 'manifest' });
  const json = (entry: Uint8Array): unknown => {
    try {
      return JSON.parse(fromUtf8(entry));
    } catch {
      throw new DomainError('backup.invalid', { reason: 'json' });
    }
  };
  const parsed = manifestSchema.safeParse(json(manifestBytes));
  if (!parsed.success) throw new DomainError('backup.invalid', { reason: 'manifest' });
  const manifest = parsed.data;
  if (manifest.formatVersion > BACKUP_FORMAT_VERSION || manifest.schemaVersion > SCHEMA_VERSION) {
    throw new DomainError('backup.futureVersion', {
      found: manifest.schemaVersion,
      supported: SCHEMA_VERSION,
    });
  }
  for (const [path, expected] of Object.entries(manifest.files)) {
    const entry = entries[path];
    if (!entry || entry.length !== expected.size || (await sha256Hex(entry)) !== expected.sha256) {
      throw new DomainError('backup.checksum', { path: path.slice(0, 200) });
    }
  }
  for (const path of Object.keys(entries)) {
    if (path !== 'manifest.json' && !Object.hasOwn(manifest.files, path))
      throw new DomainError('backup.checksum', { path: path.slice(0, 200) });
  }
  const readJson = <T>(path: string, schema: z.ZodMiniType<T>): T[] => {
    const entry = entries[path];
    if (!entry) throw new DomainError('backup.invalid', { reason: path });
    const result = z.array(schema).safeParse(json(entry));
    if (!result.success) throw new DomainError('backup.invalid', { reason: path });
    return result.data;
  };
  const assetMetas = readJson('data/assets.json', assetMetaSchema);
  const assets = assetMetas.map((meta) => {
    const data = entries[`assets/${meta.id}`];
    if (!data) throw new DomainError('backup.checksum', { path: `assets/${meta.id}` });
    return { meta, data };
  });
  for (const { meta, data } of assets) {
    if (data.length !== meta.size || (await sha256Hex(data)) !== meta.sha256)
      throw new DomainError('backup.checksum', { path: `assets/${meta.id}` });
  }
  const metaEntry = entries['data/meta.json'];
  const meta = metaEntry ? z.record(z.string(), z.unknown()).parse(json(metaEntry)) : {};
  const data: BackupData = {
    blocks: readJson('data/blocks.json', blockSchema),
    placements: readJson('data/placements.json', placementSchema),
    connectors: readJson('data/connectors.json', connectorSchema),
    revisions: readJson('data/revisions.json', revisionSchema),
    assets,
    meta,
  };
  const uniqueIds = (values: readonly { id: string }[], expected: number): Set<string> => {
    const ids = new Set(values.map((v) => v.id));
    if (ids.size !== values.length || values.length !== expected)
      throw new DomainError('backup.invalid', { reason: 'counts or duplicate IDs' });
    return ids;
  };
  const blockIds = uniqueIds(data.blocks, manifest.counts.blocks);
  uniqueIds(data.placements, manifest.counts.placements);
  uniqueIds(data.connectors, manifest.counts.connectors);
  uniqueIds(data.revisions, manifest.counts.revisions);
  const assetIds = uniqueIds(assetMetas, manifest.counts.assets);
  const missing = new Set(manifest.missingAssets ?? []);
  if ([...missing].some((id) => assetIds.has(id)))
    throw new DomainError('backup.invalid', { reason: 'missing assets' });
  if (missing.size) data.missingAssets = [...missing];
  if (
    data.placements.some((p) => !blockIds.has(p.id)) ||
    data.connectors.some((c) => !blockIds.has(c.from) || !blockIds.has(c.to)) ||
    data.revisions.some((r) => !blockIds.has(r.blockId)) ||
    [...data.blocks, ...data.revisions].some((item) =>
      assetIdsOf(item.content).some((id) => !assetIds.has(id) && !missing.has(id)),
    )
  )
    throw new DomainError('backup.invalid', { reason: 'missing reference' });
  if (manifest.workspaces) {
    if (
      budget.depth > 0 ||
      manifest.formatVersion < 2 ||
      manifest.counts.workspaces !== manifest.workspaces.length + 1 ||
      new Set(manifest.workspaces.map((s) => s.id)).size !== manifest.workspaces.length
    )
      throw new DomainError('backup.invalid');
    const listed = new Set(manifest.workspaces.map((space) => space.path));
    if (Object.keys(entries).some((path) => path.startsWith('workspaces/') && !listed.has(path)))
      throw new DomainError('backup.invalid');
    data.workspaces = [];
    for (const entry of manifest.workspaces) {
      if (
        entry.path !== `workspaces/${entry.id}.omnory` ||
        !manifest.files[entry.path] ||
        !entries[entry.path]
      )
        throw new DomainError('backup.invalid');
      const nestedBudget = { ...budget, depth: budget.depth + 1 };
      const child = await readBackupContainer(entries[entry.path]!, undefined, nestedBudget);
      budget.bytes = nestedBudget.bytes;
      budget.entries = nestedBudget.entries;
      data.workspaces.push({ id: entry.id, name: entry.name, data: child.data });
    }
  } else if (
    manifest.counts.workspaces !== undefined ||
    Object.keys(entries).some((path) => path.startsWith('workspaces/'))
  )
    throw new DomainError('backup.invalid');
  return { manifest, encrypted, totalBytes: total, data };
}
