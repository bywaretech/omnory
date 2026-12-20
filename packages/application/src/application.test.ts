import { CANVAS_VIEW, type BlockId } from '@omnory/domain';
import { MemoryVaultRepository } from '@omnory/storage';
import { textContent } from '@omnory/test-fixtures';
import { describe, expect, it } from 'vitest';
import { placementChange } from './changes';
import { WorkspaceCommands } from './commands';
import { PersistenceCoordinator } from './persistence';
import { SpatialSync } from './spatial-sync';
import { DocumentStore } from './store';

function setup() {
  const store = new DocumentStore();
  const spatial = new SpatialSync(store);
  const commands = new WorkspaceCommands(store, spatial);
  return { store, spatial, commands };
}

describe('workspace commands', () => {
  it('creates blocks without collisions', () => {
    const { store, commands, spatial } = setup();
    const a = commands.create(
      { content: textContent('a') },
      { anchor: { x: 0, y: 0 }, avoidCollisions: true },
    );
    const b = commands.create(
      { content: textContent('b') },
      { anchor: { x: 0, y: 0 }, avoidCollisions: true },
    );
    const pa = store.getState().placements.get(a)!;
    const pb = store.getState().placements.get(b)!;
    expect(pa.view).toBe(CANVAS_VIEW);
    expect(pa.x !== pb.x || pa.y !== pb.y).toBe(true);
    expect(spatial.index.size).toBe(2);
  });

  it('undoes a drag of ten blocks in one transaction', () => {
    const { store, commands } = setup();
    const ids = commands.createMany(
      Array.from({ length: 10 }, (_, i) => ({ content: textContent(`bloco ${i}`) })),
      { anchor: { x: 0, y: 0 } },
    );
    const original = new Map(ids.map((id) => [id, store.getState().placements.get(id)!]));
    for (let step = 1; step <= 5; step++) {
      store.preview(
        ids.map((id) => {
          const current = store.getState().placements.get(id)!;
          const base = original.get(id)!;
          return placementChange(current, {
            ...current,
            x: base.x + step * 10,
            y: base.y + step * 5,
          });
        }),
      );
    }
    commands.movePlacements(
      new Map(ids.map((id) => [id, { x: original.get(id)!.x + 50, y: original.get(id)!.y + 25 }])),
      original,
    );
    expect(store.getState().placements.get(ids[3]!)!.x).toBe(original.get(ids[3]!)!.x + 50);
    store.undo();
    for (const id of ids) {
      expect(store.getState().placements.get(id)!.x).toBe(original.get(id)!.x);
      expect(store.getState().placements.get(id)!.y).toBe(original.get(id)!.y);
    }
    store.undo();
    expect(store.getState().blocks.size).toBe(0);
  });

  it('coalesces typing into one undo step until sealed', () => {
    const { store, commands } = setup();
    const id = commands.create({ content: textContent('') }, { anchor: { x: 0, y: 0 } });
    commands.updateContent(id, textContent('O'), 'session-1');
    commands.updateContent(id, textContent('Ol'), 'session-1');
    commands.updateContent(id, textContent('Olá'), 'session-1');
    store.sealCoalescing();
    commands.updateContent(id, textContent('Olá!'), 'session-1');
    store.undo();
    expect(store.getState().blocks.get(id)!.content).toEqual(textContent('Olá'));
    store.undo();
    expect(store.getState().blocks.get(id)!.content).toEqual(textContent(''));
  });

  it('moves to trash, removes connectors, restores via undo', () => {
    const { store, commands, spatial } = setup();
    const [a, b] = commands.createMany(
      [{ content: textContent('a') }, { content: textContent('b') }],
      { anchor: { x: 0, y: 0 } },
    ) as [BlockId, BlockId];
    commands.connect(a, b);
    expect(store.getState().connectors.size).toBe(1);
    commands.trash([a]);
    expect(store.getState().blocks.get(a)!.deletedAt).not.toBeNull();
    expect(store.getState().connectors.size).toBe(0);
    expect(spatial.index.size).toBe(1);
    store.undo();
    expect(store.getState().connectors.size).toBe(1);
    expect(spatial.index.size).toBe(2);
  });
});

describe('persistence coordinator', () => {
  it('never reports saved before the repository commits and retries on failure', async () => {
    const store = new DocumentStore();
    const commands = new WorkspaceCommands(store, new SpatialSync(store));
    const repository = new MemoryVaultRepository();
    const persistence = new PersistenceCoordinator(store, repository, 0);
    repository.failNextWrite = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    const id = commands.create({ content: textContent('importante') }, { anchor: { x: 0, y: 0 } });
    await persistence.flush();
    const status = persistence.getStatus();
    expect(status.phase).toBe('error');
    expect(repository.blocks.has(id)).toBe(false);
    await persistence.retry();
    expect(persistence.getStatus().phase).toBe('saved');
    expect(repository.blocks.get(id)?.content).toEqual(textContent('importante'));
    persistence.destroy();
  });
});

describe('default sizes', () => {
  it('estimates taller cards for longer content', async () => {
    const { defaultSize } = await import('./defaults');
    const short = defaultSize(textContent('curto'));
    const long = defaultSize(
      textContent(
        Array.from({ length: 12 }, () => 'linha com bastante texto para quebrar').join('\n'),
      ),
    );
    expect(long.h).toBeGreaterThan(short.h * 3);
    const table = defaultSize({
      kind: 'table',
      header: true,
      rows: Array.from({ length: 10 }, () => ['a', 'b']),
    });
    expect(table.h).toBeGreaterThan(300);
  });

  it('collapses and expands in one undo step', () => {
    const { store, commands } = setup();
    const id = commands.create({ content: textContent('x') }, { anchor: { x: 0, y: 0 } });
    commands.setCollapsed([id], true);
    expect(store.getState().placements.get(id)!.collapsed).toBe(true);
    store.undo();
    expect(store.getState().placements.get(id)!.collapsed).toBe(false);
  });
});
