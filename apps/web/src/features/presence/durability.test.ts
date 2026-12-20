import { DocumentStore, type EntityWrite, PersistenceCoordinator } from '@omnory/application';
import { createCollabCodec } from '@omnory/editors/collab';
import { type Block, type BlockId, newBlockId } from '@omnory/domain';
import { CollabDocs, type CollabRecord, withBlocks } from '@omnory/sync';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';

const note = (id: BlockId, text: string): Block => ({
  id,
  content: {
    kind: 'text',
    doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
  },
  createdAt: 1,
  updatedAt: 1,
  deletedAt: null,
  locked: false,
  color: null,
});

function disk() {
  const blocks = new Map<string, Block>();
  const records = new Map<string, CollabRecord>();
  const write = async (batch: readonly EntityWrite[], meta: Record<string, unknown> = {}) => {
    for (const entry of batch)
      if (entry.kind === 'block' && entry.value) blocks.set(entry.id, entry.value);
    for (const [id, record] of Object.entries(meta)) records.set(id, record as CollabRecord);
  };
  return { blocks, records, write };
}

function remoteEdit(base: Block, text: string) {
  const author = new CollabDocs(createCollabCodec(), async () => undefined);
  const updates: Uint8Array[] = [];
  let lineage = '';
  author.onUpdate((_id, from, update) => {
    lineage = from;
    updates.push(update);
  });
  const after = note(base.id, text);
  author.follow(base, after, false);
  return { after, lineage, update: Y.mergeUpdates(updates), record: author.record(after)! };
}

function reopen(saved: ReturnType<typeof disk>, theirs: ReturnType<typeof remoteEdit>) {
  const docs = new CollabDocs(createCollabCodec(), async () => undefined);
  docs.load(saved.records);
  return docs.receive({
    local: saved.blocks.get(theirs.after.id)!,
    incoming: theirs.after,
    record: theirs.record,
    pending: false,
    newer: true,
    base: null,
  });
}

describe('shared state on disk', () => {
  it('never saves the shared state without the text it describes', async () => {
    const base = note(newBlockId(), 'Ata');
    const theirs = remoteEdit(base, 'Ata do colega');
    const saved = disk();
    await saved.write([{ kind: 'block', id: base.id, value: base }]);
    let current = base;
    const docs = new CollabDocs(createCollabCodec(), (records) => {
      const paired = withBlocks(records, () => current);
      return saved.write(paired.writes, paired.records);
    });

    current = { ...base, content: docs.applyLive(base, theirs.lineage, theirs.update)! };
    await docs.flush();

    expect(JSON.stringify(saved.blocks.get(base.id))).toContain('Ata do colega');
    expect(JSON.stringify(reopen(saved, theirs))).toContain('Ata do colega');
  });

  it('saves the shared state together with every block it writes', async () => {
    const base = note(newBlockId(), 'Ata');
    const theirs = remoteEdit(base, 'Ata do colega');
    const saved = disk();
    const store = new DocumentStore();
    const persistence = new PersistenceCoordinator(store, saved as never);
    const docs = new CollabDocs(createCollabCodec(), async () => undefined);
    persistence.companion = (ids) => docs.snapshot(ids);
    const content = docs.applyLive(base, theirs.lineage, theirs.update)!;
    store.commit(
      'sync',
      [{ kind: 'block', id: base.id, before: null, after: { ...base, content } }],
      {
        remote: true,
      },
    );
    await persistence.flush();
    persistence.destroy();

    expect(saved.records.has(base.id)).toBe(true);
    const merged = JSON.stringify(reopen(saved, theirs));
    expect(merged.match(/colega/g)).toHaveLength(1);
  });

  it('finishes only after writes already under way', async () => {
    const base = note(newBlockId(), 'Ata');
    let release = () => {};
    let written = false;
    const docs = new CollabDocs(createCollabCodec(), async () => {
      await new Promise<void>((resolve) => (release = resolve));
      written = true;
    });
    docs.open(base);
    void docs.flush();
    const drained = docs.destroy();
    setTimeout(() => release(), 5);
    await drained;
    expect(written).toBe(true);
  });

  it('leaves out the shared state of a block that is no longer loaded', () => {
    const paired = withBlocks({ gone: { l: '0', s: '' }, removed: null }, () => undefined);
    expect(paired).toEqual({ writes: [], records: { removed: null } });
  });
});
