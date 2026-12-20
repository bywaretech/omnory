import { AccountApi } from '@omnory/api-client';
import { DocumentStore, SpatialSync, WorkspaceCommands } from '@omnory/application';
import { sha256Hex } from '@omnory/crypto';
import { type AssetId, type BlockId, newAssetId } from '@omnory/domain';
import { MemoryVaultRepository } from '@omnory/storage';
import { textContent } from '@omnory/test-fixtures';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { databaseAvailable, type Harness, startHarness } from '../../../apps/api/test/harness.ts';
import { emptySyncState, SyncEngine } from './engine';
import { decodePairingCode, encodePairingCode, generateSyncKey, SyncKeys } from './keys';
import { HttpSyncTransport, joinRemoteVault } from './transport';

const available = await databaseAvailable();
const PLANS = JSON.stringify([
  {
    id: 'free',
    name: 'Free',
    limits: { storageBytes: 5_000_000, devices: 10, fileBytes: 1_000_000, retentionDays: 1 },
  },
]);

let h: Harness;
let base = '';
let api: AccountApi;
let session = '';

beforeAll(async () => {
  if (!available) return;
  h = await startHarness({ OMNORY_PLANS_JSON: PLANS, OMNORY_MAX_VAULTS_PER_ACCOUNT: '50' });
  base = h.base;
  api = new AccountApi(base);
  await api.requestCode('sync@example.com', 'pt-BR');
  const code = /\b(\d{6})\b/.exec(h.mailer.last('sync@example.com')!.subject)![1]!;
  session = ((await api.verify('sync@example.com', code, 'test')) as { token: string }).token;
});
afterAll(() => h?.close());

const entitlementFor = (vaultId: string) => ({
  get: async () => (await api.entitlement(session, vaultId)).token,
});

async function createRemoteVault(_base: string, deviceName: string) {
  return api.createVault(session, deviceName);
}

const peek = async (vault: string) =>
  (
    await h.container.db.query<{ ct: string }>(
      'SELECT ct FROM ops WHERE vault_id = $1 ORDER BY seq',
      [vault],
    )
  ).map((r) => r.ct);

async function device(
  syncKey: string,
  identity: { vaultId: string; deviceId: string; token: string },
  clock: () => number,
) {
  const store = new DocumentStore();
  const commands = new WorkspaceCommands(store, new SpatialSync(store));
  const repository = new MemoryVaultRepository();
  const transport = new HttpSyncTransport(
    base,
    identity.vaultId,
    identity.deviceId,
    identity.token,
    entitlementFor(identity.vaultId),
  );
  const engine = new SyncEngine({
    store,
    repository,
    transport,
    keys: new SyncKeys(syncKey),
    deviceId: identity.deviceId,
    state: emptySyncState(),
    saveState: async () => undefined,
    now: clock,
  });
  return { store, commands, repository, engine, transport };
}

describe.skipIf(!available)('end-to-end encrypted sync', () => {
  it('converges two devices, preserves conflict losers and never exposes plaintext', async () => {
    let time = 1_000;
    const clock = () => time;
    const syncKey = generateSyncKey();
    const first = await createRemoteVault(base, 'Mac');
    const a = await device(syncKey, first, clock);

    const id = a.commands.create(
      { content: textContent('Plano secreto de lançamento') },
      { anchor: { x: 0, y: 0 } },
    );
    const bytes = new TextEncoder().encode('conteúdo do anexo');
    const sha256 = await sha256Hex(bytes);
    const assetId = newAssetId();
    await a.repository.putAsset(
      {
        id: assetId,
        sha256,
        size: bytes.length,
        mime: 'text/plain',
        name: 'nota.txt',
        createdAt: 1,
      },
      new Blob([bytes]),
    );
    const fileId = a.commands.create(
      {
        content: {
          kind: 'file',
          assetId,
          name: 'nota.txt',
          mime: 'text/plain',
          size: bytes.length,
          sha256,
          text: null,
          preview: null,
        },
      },
      { anchor: { x: 400, y: 0 } },
    );
    await a.engine.sync();

    const serialized = JSON.stringify(await peek(first.vaultId));
    expect(serialized).not.toContain('secreto');
    expect(serialized).not.toContain(id);

    const invite = await a.transport.invite();
    const code = encodePairingCode({
      vaultId: first.vaultId,
      inviteId: invite.inviteId,
      secret: invite.secret,
      syncKey,
    });
    const decoded = decodePairingCode(code)!;
    expect(decoded.syncKey).toBe(syncKey);
    const joined = await joinRemoteVault(base, {
      vaultId: decoded.vaultId,
      inviteId: decoded.inviteId,
      secret: decoded.secret,
      deviceName: 'Phone',
      entitlement: await entitlementFor(decoded.vaultId).get(),
    });
    const b = await device(decoded.syncKey, { vaultId: decoded.vaultId, ...joined }, clock);
    await b.engine.sync();

    expect(b.store.getState().blocks.get(id)?.content).toEqual(
      textContent('Plano secreto de lançamento'),
    );
    expect(b.store.getState().placements.get(id)).toEqual(a.store.getState().placements.get(id));
    expect(await (await b.repository.getAsset(assetId as AssetId))?.text()).toBe(
      'conteúdo do anexo',
    );
    expect(b.store.getState().blocks.get(fileId)).toBeDefined();

    time = 2_000;
    a.commands.updateContent(id, textContent('versão do Mac'));
    time = 3_000;
    b.commands.updateContent(id, textContent('versão do celular'));
    await a.engine.sync();
    const report = await b.engine.sync();
    expect(report.conflicts).toBe(1);
    await a.engine.sync();
    expect(a.store.getState().blocks.get(id)?.content).toEqual(textContent('versão do celular'));
    expect(b.store.getState().blocks.get(id)?.content).toEqual(textContent('versão do celular'));

    time = 4_000;
    a.commands.purge([fileId as BlockId]);
    await a.engine.sync();
    await b.engine.sync();
    expect(b.store.getState().blocks.has(fileId)).toBe(false);

    while (a.store.undo());
    expect(a.store.getState().blocks.get(id)?.content).not.toEqual(textContent('versão do Mac'));
    for (const side of [a, b]) {
      const revisions = await side.repository.listRevisions(id);
      expect(revisions.map((r) => r.content)).toContainEqual(textContent('versão do Mac'));
    }
  });

  it('merges concurrent edits to different paragraphs instead of discarding one side', async () => {
    let time = 10_000;
    const clock = () => time;
    const syncKey = generateSyncKey();
    const first = await createRemoteVault(base, 'Mac');
    const a = await device(syncKey, first, clock);
    const id = a.commands.create(
      { content: textContent('Pauta\nprimeiro item\nsegundo item') },
      { anchor: { x: 0, y: 0 } },
    );
    await a.engine.sync();
    const invite = await a.transport.invite();
    const joined = await joinRemoteVault(base, {
      vaultId: first.vaultId,
      inviteId: invite.inviteId,
      secret: invite.secret,
      deviceName: 'Phone',
      entitlement: await entitlementFor(first.vaultId).get(),
    });
    const b = await device(syncKey, { vaultId: first.vaultId, ...joined }, clock);
    await b.engine.sync();

    time = 11_000;
    a.commands.updateContent(id, textContent('Pauta\nprimeiro item revisado\nsegundo item'));
    time = 12_000;
    b.commands.updateContent(id, textContent('Pauta\nprimeiro item\nsegundo item\nterceiro item'));
    await a.engine.sync();
    const report = await b.engine.sync();
    expect(report.merged).toBe(1);
    expect(report.conflicts).toBe(0);
    await a.engine.sync();
    const expected = textContent('Pauta\nprimeiro item revisado\nsegundo item\nterceiro item');
    expect(b.store.getState().blocks.get(id)?.content).toEqual(expected);
    expect(a.store.getState().blocks.get(id)?.content).toEqual(expected);
    expect((await b.repository.listRevisions(id)).map((r) => r.content)).toContainEqual(
      textContent('Pauta\nprimeiro item\nsegundo item\nterceiro item'),
    );
  });

  it('keeps checklist items, table cells changed by both sides, even when the later push was edited earlier', async () => {
    let time = 1_000;
    const clock = () => time;
    const syncKey = generateSyncKey();
    const first = await createRemoteVault(base, 'Mac');
    const a = await device(syncKey, first, clock);
    const list = a.commands.create(
      {
        content: {
          kind: 'checklist',
          title: 'Compras',
          items: [
            { id: '1', text: 'pão', done: false },
            { id: '2', text: 'leite', done: false },
          ],
        },
      },
      { anchor: { x: 0, y: 0 } },
    );
    const table = a.commands.create(
      { content: { kind: 'table', header: false, rows: [['a', 'b']] } },
      { anchor: { x: 400, y: 0 } },
    );
    await a.engine.sync();
    const invite = await a.transport.invite();
    const entitlement = (await api.entitlement(session, first.vaultId)).token;
    const second = await joinRemoteVault(base, {
      vaultId: first.vaultId,
      inviteId: invite.inviteId,
      secret: invite.secret,
      deviceName: 'PC',
      entitlement,
    });
    const b = await device(syncKey, { vaultId: first.vaultId, ...second }, clock);
    await b.engine.sync();

    const check = (d: typeof a, index: number) => {
      const content = d.store.getState().blocks.get(list)!.content;
      if (content.kind !== 'checklist') throw new Error('kind');
      d.commands.updateContent(list, {
        ...content,
        items: content.items.map((item, i) => (i === index ? { ...item, done: true } : item)),
      });
    };
    const cell = (d: typeof a, column: number, value: string) => {
      const content = d.store.getState().blocks.get(table)!.content;
      if (content.kind !== 'table') throw new Error('kind');
      const row = [...content.rows[0]!];
      row[column] = value;
      d.commands.updateContent(table, { ...content, rows: [row] });
    };
    time = 2_000;
    check(b, 1);
    cell(b, 1, 'do PC');
    time = 3_000;
    check(a, 0);
    cell(a, 0, 'do Mac');
    await a.engine.sync();
    time = 4_000;
    await b.engine.sync();
    await a.engine.sync();

    for (const d of [a, b]) {
      expect(d.store.getState().blocks.get(list)!.content).toMatchObject({
        items: [{ done: true }, { done: true }],
      });
      expect(d.store.getState().blocks.get(table)!.content).toMatchObject({
        rows: [['do Mac', 'do PC']],
      });
    }
    a.engine.destroy();
    b.engine.destroy();
  });

  it('rejects envelopes encrypted with another key', async () => {
    const vault = await createRemoteVault(base, 'Mac');
    const honest = await device(generateSyncKey(), vault, () => 1);
    honest.commands.create({ content: textContent('x') }, { anchor: { x: 0, y: 0 } });
    await honest.engine.sync();
    const attacker = await device(generateSyncKey(), vault, () => 1);
    const report = await attacker.engine.sync();
    expect(report.rejected).toBeGreaterThan(0);
    expect(attacker.store.getState().blocks.size).toBe(0);
  });
});

describe.skipIf(!available)('sync lifecycle', () => {
  it('retains edits made while a push is awaiting acknowledgement', async () => {
    const vault = await createRemoteVault(base, 'Mac');
    const key = generateSyncKey();
    const a = await device(key, vault, () => 1000);
    try {
      const id = a.commands.create(
        { content: textContent('primeira versão') },
        { anchor: { x: 0, y: 0 } },
      );
      const originalPush = a.transport.push.bind(a.transport);
      let acknowledge!: () => void;
      let started!: () => void;
      const waiting = new Promise<void>((resolve) => {
        acknowledge = resolve;
      });
      const pushing = new Promise<void>((resolve) => {
        started = resolve;
      });
      a.transport.push = async (ops) => {
        started();
        await waiting;
        return originalPush(ops);
      };
      const first = a.engine.sync();
      await pushing;
      a.commands.updateContent(id, textContent('edição durante envio'));
      acknowledge();
      await first;
      expect(a.engine.pending).toBe(1);
      a.transport.push = originalPush;
      await a.engine.sync();
      expect(a.engine.pending).toBe(0);
      const b = await device(key, vault, () => 1000);
      try {
        await b.engine.sync();
        expect(b.store.getState().blocks.get(id)?.content).toEqual(
          textContent('edição durante envio'),
        );
      } finally {
        b.engine.destroy();
      }
    } finally {
      a.engine.destroy();
    }
  });

  it('does not apply a pending pull after the engine is destroyed', async () => {
    const vault = await createRemoteVault(base, 'Mac');
    const a = await device(generateSyncKey(), vault, () => 1000);
    let release!: () => void;
    a.transport.pull = async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return { ops: [], more: false, cursor: 0 };
    };
    const running = a.engine.sync();
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    a.engine.destroy();
    release();
    await expect(running).rejects.toThrow('sync stopped');
    expect(a.store.getState().blocks.size).toBe(0);
    await expect(a.engine.sync()).rejects.toThrow('sync stopped');
  });
});

it.skipIf(!available)(
  'pauses at an operation boundary and keeps local changes queued until resume',
  async () => {
    const vault = await createRemoteVault(base, 'Mac');
    const a = await device(generateSyncKey(), vault, () => 1000);
    try {
      const originalPull = a.transport.pull.bind(a.transport);
      let release!: () => void;
      a.transport.pull = async (cursor) => {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return originalPull(cursor);
      };
      const running = a.engine.sync();
      let paused = false;
      const pausing = a.engine.pause().then(() => {
        paused = true;
      });
      expect(paused).toBe(false);
      await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      release();
      await running;
      await pausing;
      a.commands.create(
        { content: textContent('criado durante restauração') },
        { anchor: { x: 0, y: 0 } },
      );
      expect(a.engine.pending).toBe(2);
      await expect(a.engine.sync()).rejects.toThrow('sync stopped');
      a.transport.pull = originalPull;
      a.engine.resume();
      await a.engine.sync();
      expect(a.engine.pending).toBe(0);
    } finally {
      a.engine.destroy();
    }
  },
);

describe.skipIf(!available)('plan limits', () => {
  it('blocks on quota without losing queued edits, then resumes when space is available', async () => {
    const vault = await createRemoteVault(base, 'Mac');
    const a = await device(generateSyncKey(), vault, () => 1000);
    try {
      await h.container.db.query('UPDATE vaults SET op_bytes = $2 WHERE id = $1', [
        vault.vaultId,
        4_999_990,
      ]);
      a.commands.create({ content: textContent('x'.repeat(500)) }, { anchor: { x: 0, y: 0 } });
      await expect(a.engine.sync()).rejects.toMatchObject({ code: 'quota_exceeded' });
      expect(a.engine.getStatus()).toMatchObject({ phase: 'blocked', reason: 'quota' });
      expect(a.engine.isBlocked).toBe(true);
      expect(a.engine.pending).toBe(2);
      a.engine.schedule(0);
      await h.container.db.query('UPDATE vaults SET op_bytes = 0 WHERE id = $1', [vault.vaultId]);
      a.engine.resume();
      await a.engine.sync();
      expect(a.engine.pending).toBe(0);
      expect(a.engine.getStatus()).toMatchObject({ phase: 'idle' });
    } finally {
      a.engine.destroy();
    }
  });

  it('applies everything even when an attachment is gone from the relay, and the owner restores it', async () => {
    let time = 10_000;
    const clock = () => time;
    const syncKey = generateSyncKey();
    const first = await createRemoteVault(base, 'Mac');
    const a = await device(syncKey, first, clock);
    const note = a.commands.create(
      { content: textContent('Nota que não depende do anexo') },
      { anchor: { x: 0, y: 0 } },
    );
    const bytes = new TextEncoder().encode('anexo que o servidor vai perder');
    const sha256 = await sha256Hex(bytes);
    const assetId = newAssetId();
    await a.repository.putAsset(
      {
        id: assetId,
        sha256,
        size: bytes.length,
        mime: 'text/plain',
        name: 'perdido.txt',
        createdAt: 1,
      },
      new Blob([bytes]),
    );
    const file = a.commands.create(
      {
        content: {
          kind: 'file',
          assetId,
          name: 'perdido.txt',
          mime: 'text/plain',
          size: bytes.length,
          sha256,
          text: null,
          preview: null,
        },
      },
      { anchor: { x: 400, y: 0 } },
    );
    await a.engine.sync();
    for (const key of [...h.blobs.objects.keys()])
      if (key.startsWith(first.vaultId)) h.blobs.objects.delete(key);

    const invite = await a.transport.invite();
    const joined = await joinRemoteVault(base, {
      vaultId: first.vaultId,
      inviteId: invite.inviteId,
      secret: invite.secret,
      deviceName: 'Phone',
      entitlement: await entitlementFor(first.vaultId).get(),
    });
    const b = await device(syncKey, { vaultId: first.vaultId, ...joined }, clock);
    await b.engine.sync();
    expect(b.store.getState().blocks.get(note)?.content).toEqual(
      textContent('Nota que não depende do anexo'),
    );
    expect(b.store.getState().blocks.has(file)).toBe(true);
    expect(await b.repository.getAsset(assetId)).toBeNull();
    expect(b.engine.getStatus()).toMatchObject({ phase: 'idle', missing: 1 });

    time += 7 * 60 * 60_000;
    await a.engine.sync();
    expect([...h.blobs.objects.keys()].filter((key) => key.startsWith(first.vaultId))).toHaveLength(
      1,
    );
    await b.engine.sync({ force: true });
    expect(await b.repository.getAsset(assetId)).not.toBeNull();
    expect(b.engine.getStatus()).toEqual({ phase: 'idle', lastSyncAt: expect.any(Number) });
  });

  it('reports retained blob keys so the relay can collect unreferenced uploads', async () => {
    const vault = await createRemoteVault(base, 'Mac');
    let time = 1000;
    const a = await device(generateSyncKey(), vault, () => time);
    try {
      const ids: BlockId[] = [];
      for (const text of ['mantido', 'descartado']) {
        const bytes = new TextEncoder().encode(text);
        const sha256 = await sha256Hex(bytes);
        const assetId = newAssetId();
        const meta = {
          id: assetId,
          sha256,
          size: bytes.length,
          mime: 'text/plain',
          name: `${text}.txt`,
          createdAt: 1,
        };
        await a.repository.putAsset(meta, new Blob([bytes]));
        ids.push(
          a.commands.create(
            {
              content: {
                kind: 'file',
                assetId,
                name: meta.name,
                mime: meta.mime,
                size: meta.size,
                sha256,
                text: null,
                preview: null,
              },
            },
            { anchor: { x: 0, y: 0 } },
          ),
        );
      }
      await a.engine.sync();
      const rows = () =>
        h.container.db.query<{ orphaned_at: number | null }>(
          'SELECT orphaned_at FROM blobs WHERE vault_id = $1',
          [vault.vaultId],
        );
      expect(await rows()).toHaveLength(2);
      expect((await rows()).every((r) => r.orphaned_at === null)).toBe(true);
      a.commands.purge([ids[1]!]);
      await h.container.db.query(
        'UPDATE blobs SET created_at = created_at - 7200000 WHERE vault_id = $1',
        [vault.vaultId],
      );
      time += 7 * 60 * 60_000;
      await a.engine.sync();
      expect((await rows()).filter((r) => r.orphaned_at !== null)).toHaveLength(1);
    } finally {
      a.engine.destroy();
    }
  });
});
