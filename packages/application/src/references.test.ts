import { expect, it } from 'vitest';
import { newBlockId, clipboardPayloadSchema, MAX_BLOCK_REFERENCES } from '@omnory/domain';
import { textContent } from '@omnory/test-fixtures';
import { MemoryVaultRepository } from '@omnory/storage';
import { DocumentStore } from './store';
import { SpatialSync } from './spatial-sync';
import { WorkspaceCommands } from './commands';
import { ReferenceIndex } from './references';
import { PersistenceCoordinator } from './persistence';
function setup() {
  const store = new DocumentStore(),
    spatial = new SpatialSync(store),
    commands = new WorkspaceCommands(store, spatial),
    references = new ReferenceIndex(store);
  const ids = commands.createMany(
    ['Origem', 'Destino', 'Externo'].map((name) => ({ content: textContent(name) })),
    { anchor: { x: 0, y: 0 } },
  );
  return {
    store,
    commands,
    references,
    spatial,
    ids,
    close: () => {
      references.destroy();
      spatial.destroy();
    },
  };
}
it('keeps stable IDs through edits, movement, undo/redo, loading and clearing the backlink index', () => {
  const { store, commands, references, ids, close } = setup();
  const [a, b] = ids;
  try {
    expect(commands.addReference(a!, b!)).toBe(true);
    expect([...references.backlinks(b!)]).toEqual([a]);
    commands.updateContent(b!, textContent('Destino renomeado'));
    commands.movePlacements(new Map([[b!, { x: 1000, y: 1000 }]]));
    expect(store.getState().blocks.get(a!)!.references).toEqual([b]);
    expect(commands.removeReference(a!, b!)).toBe(true);
    expect(references.backlinks(b!).size).toBe(0);
    store.undo();
    expect([...references.backlinks(b!)]).toEqual([a]);
    store.redo();
    expect(references.backlinks(b!).size).toBe(0);
    store.undo();
    const state = store.getState();
    store.load({
      blocks: [...state.blocks.values()],
      placements: [...state.placements.values()],
      connectors: [],
    });
    expect([...references.backlinks(b!)]).toEqual([a]);
    store.reset();
    expect(references.backlinks(b!).size).toBe(0);
  } finally {
    close();
  }
});
it('preserves references through trash/restore and makes a purged destination explicitly dangling', () => {
  const { store, commands, references, ids, close } = setup();
  const [a, b] = ids;
  try {
    commands.addReference(a!, b!);
    commands.trash([b!]);
    expect(store.getState().blocks.get(a!)!.references).toEqual([b]);
    expect([...references.backlinks(b!)]).toEqual([a]);
    commands.restore([b!]);
    commands.purge([b!]);
    expect(store.getState().blocks.get(a!)!.references).toEqual([b]);
    expect([...references.backlinks(b!)]).toEqual([a]);
    expect(commands.removeReference(a!, b!)).toBe(true);
    commands.addReference(a!, ids[2]!);
    commands.purge([a!]);
    expect(references.backlinks(ids[2]!).size).toBe(0);
  } finally {
    close();
  }
});
it('rejects self links, duplicates, unavailable destinations, locked sources and the reference limit', () => {
  const { store, commands, ids, close } = setup();
  const [a, b] = ids;
  try {
    expect(commands.addReference(a!, a!)).toBe(false);
    expect(commands.addReference(a!, newBlockId())).toBe(false);
    expect(commands.addReference(a!, b!)).toBe(true);
    expect(commands.addReference(a!, b!)).toBe(false);
    commands.setLocked([a!], true);
    expect(commands.removeReference(a!, b!)).toBe(false);
    expect(commands.addReference(a!, ids[2]!)).toBe(false);
    commands.setLocked([a!], false);
    commands.trash([ids[2]!]);
    expect(commands.addReference(a!, ids[2]!)).toBe(false);
    const state = store.getState();
    store.load({
      blocks: [...state.blocks.values()].map((block) =>
        block.id === a
          ? {
              ...block,
              references: Array.from({ length: MAX_BLOCK_REFERENCES }, () => newBlockId()),
            }
          : block,
      ),
      placements: [...state.placements.values()],
      connectors: [],
    });
    expect(commands.addReference(a!, b!)).toBe(false);
  } finally {
    close();
  }
});
it('remaps internal references when duplicating or pasting a group while preserving external IDs and one-step paste undo', () => {
  const { store, commands, references, ids, close } = setup();
  const [a, b, c] = ids;
  try {
    commands.addReference(a!, b!);
    commands.addReference(a!, c!);
    const copies = commands.duplicate([a!, b!]);
    expect(store.getState().blocks.get(copies[0]!)!.references).toEqual([copies[1], c]);
    expect([...references.backlinks(copies[1]!)]).toEqual([copies[0]]);
    const items = [a!, b!].map((id) => ({
      sourceId: id,
      references: store.getState().blocks.get(id)!.references,
      content: store.getState().blocks.get(id)!.content,
      dx: 0,
      dy: 0,
      w: 320,
      h: 100,
    }));
    const parsed = clipboardPayloadSchema.parse({ v: 1, items });
    const pasted = commands.paste(parsed.items, { x: 2000, y: 1000 });
    expect(store.getState().blocks.get(pasted[0]!)!.references).toEqual([pasted[1], c]);
    store.undo();
    expect(pasted.every((id) => !store.getState().blocks.has(id))).toBe(true);
    store.redo();
    expect(store.getState().blocks.get(pasted[0]!)!.references).toEqual([pasted[1], c]);
  } finally {
    close();
  }
});
it('persists reference metadata with the existing block transaction and reloads backlinks', async () => {
  const { store, commands, ids, close } = setup(),
    repository = new MemoryVaultRepository(),
    persistence = new PersistenceCoordinator(store, repository, 0);
  try {
    const initial = store.getState();
    await repository.restore({
      replace: true,
      snapshot: {
        blocks: [...initial.blocks.values()],
        placements: [...initial.placements.values()],
        connectors: [],
      },
      revisions: [],
      assets: [],
      meta: {},
    });
    commands.addReference(ids[0]!, ids[1]!);
    await persistence.requireSaved();
    const snapshot = (await repository.load()).snapshot;
    expect(snapshot.blocks).toHaveLength(3);
    expect(snapshot.blocks.find((b) => b.id === ids[0])?.references).toEqual([ids[1]]);
    const loaded = new DocumentStore();
    loaded.load(snapshot);
    const index = new ReferenceIndex(loaded);
    expect([...index.backlinks(ids[1]!)]).toEqual([ids[0]]);
    index.destroy();
  } finally {
    persistence.destroy();
    close();
  }
});
