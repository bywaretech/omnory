import 'fake-indexeddb/auto';
import type { Platform } from '@omnory/platform';
import { makeBlock, textContent } from '@omnory/test-fixtures';
import { describe, expect, it } from 'vitest';
import { SpaceManager } from './spaces';

const platform = { capabilities: { kind: 'web' } } as Platform;
describe('workspace directory', () => {
  it('persists an isolated namespace and active workspace across reopening', async () => {
    const key = crypto.randomUUID();
    const manager = await SpaceManager.open(platform, key);
    const first = await manager.create('Trabalho');
    const second = await manager.create('Pessoal');
    const a = await manager.repository(first.id);
    const b = await manager.repository(second.id);
    const block = makeBlock(textContent('apenas trabalho'));
    await a.write([{ kind: 'block', id: block.id, value: block }]);
    await a.setMeta('syncIdentity', { vaultId: 'one' });
    expect((await b.load()).snapshot.blocks).toEqual([]);
    expect(await b.getMeta('syncIdentity')).toBeUndefined();
    await manager.setActive(first.id);
    manager.close();
    const reopened = await SpaceManager.open(platform, key);
    expect(reopened.getSnapshot().activeId).toBe(first.id);
    expect((await (await reopened.repository(first.id)).load()).snapshot.blocks).toEqual([block]);
    expect((await (await reopened.repository(second.id)).load()).snapshot.blocks).toEqual([]);
    await expect(reopened.setActive(crypto.randomUUID())).rejects.toThrow();
    expect(reopened.getSnapshot().activeId).toBe(first.id);
    reopened.close();
  });
  it('publishes bundle imports together and never overwrites an existing workspace', async () => {
    const manager = await SpaceManager.open(platform, crypto.randomUUID());
    const entry = await manager.create('Original');
    const repo = await manager.repository(entry.id);
    const original = makeBlock(textContent('preservar'));
    await repo.write([{ kind: 'block', id: original.id, value: original }]);
    const other = makeBlock(textContent('backup'));
    const data = {
      blocks: [other],
      placements: [],
      connectors: [],
      revisions: [],
      assets: [],
      meta: { settings: { spaceName: 'Original' } },
    };
    let checks = 0;
    await expect(
      manager.importBackups(
        { ...data, workspaces: [{ id: crypto.randomUUID(), name: 'Outro', data }] },
        undefined,
        () => {
          if (++checks === 4) throw new Error('cancel');
        },
      ),
    ).rejects.toThrow();
    expect(manager.getSnapshot().spaces).toHaveLength(2);
    const imported = await manager.importBackups(data, undefined, () => undefined);
    expect(imported[0]?.name).toBe('Original (2)');
    expect((await repo.load()).snapshot.blocks).toEqual([original]);
    expect((await (await manager.repository(imported[0]!.id)).load()).snapshot.blocks).toEqual([
      other,
    ]);
    manager.close();
  });
});
