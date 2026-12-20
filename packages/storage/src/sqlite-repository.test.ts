import 'fake-indexeddb/auto';
import { DatabaseSync } from 'node:sqlite';
import { createKeyring } from '@omnory/crypto';
import { makeBlock, makePlacement, textContent } from '@omnory/test-fixtures';
import { describe, expect, it } from 'vitest';
import { IdbVaultRepository } from './idb-repository';
import { sealedCodec } from './codec';
import {
  fromWire,
  toWire,
  type RecordDriver,
  type ReadQuery,
  type RecordMutation,
  type WireRow,
} from './record-driver';
import { SqliteVaultRepository } from './sqlite-repository';

class TestSqliteDriver implements RecordDriver {
  db = new DatabaseSync(':memory:');
  revision = 0;
  constructor() {
    this.db.exec('CREATE TABLE records(store TEXT,key TEXT,value TEXT,PRIMARY KEY(store,key))');
  }
  async read(queries: ReadQuery[]) {
    const rows = queries.flatMap((q) =>
      this.db
        .prepare('SELECT value FROM records WHERE store=? AND (? IS NULL OR key=?)')
        .all(q.store, q.key ?? null, q.key ?? null)
        .map((r) => fromWire(JSON.parse(r['value'] as string) as WireRow))
        .filter((r) => !q.index || (r.value as Record<string, unknown>)[q.index] === q.value),
    );
    return { revision: this.revision, rows };
  }
  async commit(ops: RecordMutation[], expected?: number) {
    const encoded = await Promise.all(
      ops.map(async (op) => ('row' in op ? { ...op, row: await toWire(op.row) } : op)),
    );
    if (expected !== undefined && expected !== this.revision) throw new Error('concurrent write');
    this.db.exec('BEGIN');
    try {
      for (const op of encoded) {
        if ('row' in op)
          this.db
            .prepare(
              `${op.op === 'add' ? 'INSERT' : 'INSERT OR REPLACE'} INTO records VALUES(?,?,?)`,
            )
            .run(op.row.store, op.row.key, JSON.stringify(op.row));
        else if (op.op === 'delete')
          this.db.prepare('DELETE FROM records WHERE store=? AND key=?').run(op.store, op.key);
        else this.db.prepare('DELETE FROM records WHERE store=?').run(op.store);
      }
      this.db.exec('COMMIT');
      this.revision++;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
}

async function setup(sealed = false) {
  const original = await IdbVaultRepository.open(crypto.randomUUID());
  const block = makeBlock(textContent('preservar meu workspace'));
  await original.write([
    { kind: 'block', id: block.id, value: block },
    { kind: 'placement', id: block.id, value: makePlacement(block, 12, 25) },
  ]);
  const meta = {
    id: block.id as never,
    sha256: 'a'.repeat(64),
    size: 5,
    mime: 'text/plain',
    name: 'local.txt',
    createdAt: 1,
  };
  await original.putAsset(meta, new Blob(['local']));
  await original.setMeta('syncIdentity', { token: 'session' });
  const { dek, keyring } = await createKeyring('uma senha segura', {
    withRecovery: true,
    params: { memoryKiB: 8192, iterations: 1, parallelism: 1 },
  });
  if (sealed) await original.reencode(sealedCodec(dek), keyring);
  const driver = new TestSqliteDriver();
  const repo = await SqliteVaultRepository.open(driver, () => original.exportRaw());
  return { repo, original, block, meta, driver, dek, keyring };
}

describe('SQLite repository migration and durability', () => {
  it('migrates every store, keeps the source, and reopens without IndexedDB', async () => {
    const { repo, original, block, meta, driver } = await setup();
    expect((await repo.load()).snapshot.blocks).toEqual([block]);
    expect(await (await repo.getAsset(meta.id))?.text()).toBe('local');
    expect(await repo.getMeta('syncIdentity')).toEqual({ token: 'session' });
    expect((await original.load()).snapshot.blocks).toEqual([block]);
    repo.close();
    original.close();
    const reopened = await SqliteVaultRepository.open(driver, async () => {
      throw new Error('browser data deleted');
    });
    expect((await reopened.load()).snapshot.blocks).toEqual([block]);
    expect(await (await reopened.getAsset(meta.id))?.text()).toBe('local');
  });
  it('migrates protected records without plaintext and preserves password recovery', async () => {
    const { repo, block, meta, driver, dek, keyring } = await setup(true);
    expect((await repo.system()).keyring).toEqual(keyring);
    expect(JSON.stringify(driver.db.prepare('SELECT * FROM records').all())).not.toContain(
      'preservar meu workspace',
    );
    expect((await repo.load()).quarantined).toHaveLength(2);
    repo.useCodec(sealedCodec(dek));
    expect((await repo.load()).snapshot.blocks).toEqual([block]);
    expect(await (await repo.getAsset(meta.id))?.text()).toBe('local');
    await repo.reencode((await import('./codec')).plainCodec, null);
    expect(await (await repo.getAsset(meta.id))?.text()).toBe('local');
    expect((await repo.system()).keyring).toBeNull();
  });
  it('rolls back a failed restore and detects asset collisions', async () => {
    const { repo, block, meta } = await setup();
    await expect(
      repo.restore({
        replace: false,
        snapshot: { blocks: [block], placements: [], connectors: [] },
        assets: [],
        revisions: [],
        meta: { changed: true },
      }),
    ).rejects.toThrow();
    expect(await repo.getMeta('changed')).toBeUndefined();
    await expect(
      repo.restore({
        replace: false,
        snapshot: { blocks: [], placements: [], connectors: [] },
        assets: [{ meta: { ...meta, sha256: 'b'.repeat(64) }, data: new Blob(['other']) }],
        revisions: [],
        meta: {},
      }),
    ).rejects.toThrow();
    expect(await (await repo.getAsset(meta.id))?.text()).toBe('local');
  });
  it('does not initialize a blank vault when legacy migration fails', async () => {
    const driver = new TestSqliteDriver();
    await expect(
      SqliteVaultRepository.open(driver, async () => {
        throw new Error('disk read failed');
      }),
    ).rejects.toThrow();
    expect((await driver.read([{ store: 'system' }])).rows).toEqual([]);
  });
});
