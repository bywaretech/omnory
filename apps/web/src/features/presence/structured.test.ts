import { createCollabCodec } from '@omnory/editors/collab';
import { type Block, type BlockContent, newBlockId } from '@omnory/domain';
import { CollabDocs, mergeFields } from '@omnory/sync';
import { describe, expect, it } from 'vitest';
import { shiftCaret } from './caret';

const block = (content: BlockContent, id = newBlockId()): Block => ({
  id,
  content,
  createdAt: 1,
  updatedAt: 1,
  deletedAt: null,
  locked: false,
  color: null,
});

const device = () => new CollabDocs(createCollabCodec(), async () => undefined);

function concurrently(base: BlockContent, mine: BlockContent, theirs: BlockContent) {
  const start = block(base);
  const a = device();
  const b = device();
  const fromA = block(mine, start.id);
  const fromB = block(theirs, start.id);
  a.follow(start, fromA, false);
  b.follow(start, fromB, false);
  const take = (docs: CollabDocs, local: Block, incoming: Block, from: CollabDocs) =>
    mergeFields(
      start,
      local,
      incoming,
      docs.receive({
        local,
        incoming,
        record: from.record(incoming)!,
        pending: true,
        newer: true,
        base: start,
      })!,
      true,
    ).content;
  const onA = take(a, fromA, fromB, b);
  const onB = take(b, fromB, fromA, a);
  expect(onA).toEqual(onB);
  return onA;
}

const list = (title: string, ...items: [string, string, boolean?][]): BlockContent => ({
  kind: 'checklist',
  title,
  items: items.map(([id, text, done]) => ({ id, text, done: done ?? false })),
});

const table = (...rows: string[][]): BlockContent => ({ kind: 'table', header: false, rows });

describe('shared checklists and tables', () => {
  it('combines two people typing in the same item and the same title', () => {
    expect(
      concurrently(
        list('Feira', ['1', 'banana']),
        list('Feira de sábado', ['1', '6 banana']),
        list('Minha Feira', ['1', 'banana prata', true]),
      ),
    ).toEqual(list('Minha Feira de sábado', ['1', '6 banana prata', true]));
  });

  it('keeps items added and removed on both sides', () => {
    const result = concurrently(
      list('x', ['1', 'um'], ['2', 'dois']),
      list('x', ['1', 'um'], ['2', 'dois'], ['3', 'do dono']),
      list('x', ['2', 'dois'], ['4', 'do colega']),
    );
    expect(result.kind === 'checklist' && result.items.map((i) => i.id).sort()).toEqual([
      '2',
      '3',
      '4',
    ]);
  });

  it('combines two people typing in the same table cell', () => {
    expect(
      concurrently(table(['total', '']), table(['total geral', '']), table(['o total', 'ok'])),
    ).toEqual(table(['o total geral', 'ok']));
  });

  it('keeps a row added by one side and a column added by the other', () => {
    const result = concurrently(
      table(['a', 'b']),
      table(['a', 'b'], ['c', 'd']),
      table(['a', 'b', 'nova']),
    );
    expect(result).toEqual(table(['a', 'b', 'nova'], ['c', 'd', '']));
  });

  it('round-trips edits with many identical cells without moving them around', () => {
    const docs = device();
    const start = block(table(['', '', ''], ['', '', '']));
    const after = block(table(['', 'x', ''], ['', '', '']), start.id);
    docs.follow(start, after, false);
    expect(docs.record(after)).not.toBeNull();
    expect(createCollabCodec().fingerprint(after.content)).toBe(
      createCollabCodec().fingerprint(
        createCollabCodec().read(docs.open(after)!.doc, after.content),
      ),
    );
    const removed = block(table(['', 'x', '']), start.id);
    docs.follow(after, removed, false);
    expect(createCollabCodec().read(docs.open(removed)!.doc, removed.content)).toEqual(
      removed.content,
    );
  });

  it('keeps the caret next to what the person was typing', () => {
    expect(shiftCaret('banana', '6 banana', 6)).toBe(8);
    expect(shiftCaret('banana', 'banana prata', 3)).toBe(3);
    expect(shiftCaret('banana', 'banana', 2)).toBe(2);
    expect(shiftCaret('abc def', 'abc', 7)).toBe(3);
  });
});
