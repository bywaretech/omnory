import type { Block, BlockContent } from '@omnory/domain';
import { docFromPlainText } from '@omnory/domain';
import { describe, expect, it } from 'vitest';
import { mergeBlocks, mergeSequence } from './merge';

const block = (content: BlockContent, extra: Partial<Block> = {}): Block =>
  ({
    id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
    content,
    createdAt: 1,
    updatedAt: 2,
    deletedAt: null,
    locked: false,
    color: null,
    ...extra,
  }) as Block;
const text = (value: string) => block({ kind: 'text', doc: docFromPlainText(value) });
const plain = (b: Block | null) =>
  b && b.content.kind === 'text'
    ? (b.content.doc.content ?? []).map((p) => p.content?.[0]?.text ?? '').join('\n')
    : null;

describe('three-way merge', () => {
  it('merges sequences edited in different places and refuses overlapping edits', () => {
    expect(mergeSequence(['a', 'b', 'c'], ['A', 'b', 'c'], ['a', 'b', 'C'])).toEqual([
      'A',
      'b',
      'C',
    ]);
    expect(mergeSequence(['a', 'b'], ['a', 'x', 'b'], ['a', 'b', 'y'])).toEqual([
      'a',
      'x',
      'b',
      'y',
    ]);
    expect(mergeSequence(['a', 'b'], ['a'], ['a', 'b', 'c'])).toBeNull();
    expect(mergeSequence(['a', 'b', 'c'], ['b', 'c'], ['a', 'b', 'c', 'd'])).toEqual([
      'b',
      'c',
      'd',
    ]);
    expect(mergeSequence(['a', 'b'], ['a', 'X'], ['a', 'Y'])).toBeNull();
    expect(mergeSequence(['a'], ['a', 'z'], ['a', 'z'])).toEqual(['a', 'z']);
  });

  it('combines concurrent edits to different paragraphs of a note', () => {
    const base = text('Título\nprimeiro\nsegundo\nterceiro');
    const local = text('Título\nprimeiro editado\nsegundo\nterceiro');
    const remote = text('Título\nprimeiro\nsegundo\nterceiro revisto\nquarto');
    expect(plain(mergeBlocks(base, local, remote))).toBe(
      'Título\nprimeiro editado\nsegundo\nterceiro revisto\nquarto',
    );
    expect(mergeBlocks(base, text('Título\nA'), text('Título\nB'))).toBeNull();
  });

  it('merges checklist items by id, block fields and code lines', () => {
    const items = (list: [string, string, boolean][]) =>
      block({
        kind: 'checklist',
        title: 'Viagem',
        items: list.map(([id, t, done]) => ({ id, text: t, done })),
      });
    const merged = mergeBlocks(
      items([
        ['1', 'passaporte', false],
        ['2', 'mala', false],
      ]),
      items([
        ['1', 'passaporte', true],
        ['2', 'mala', false],
      ]),
      items([
        ['1', 'passaporte', false],
        ['2', 'mala grande', false],
        ['3', 'chinelo', false],
      ]),
    );
    expect(merged?.content).toEqual({
      kind: 'checklist',
      title: 'Viagem',
      items: [
        { id: '1', text: 'passaporte', done: true },
        { id: '2', text: 'mala grande', done: false },
        { id: '3', text: 'chinelo', done: false },
      ],
    });
    const base = text('x');
    expect(mergeBlocks(base, { ...base, color: 'red' }, { ...base, pinned: true })).toMatchObject({
      color: 'red',
      pinned: true,
    });
    const code = (source: string) =>
      block({ kind: 'code', language: 'ts', source, lineNumbers: false, filename: null });
    expect(mergeBlocks(code('a\nb\nc'), code('a1\nb\nc'), code('a\nb\nc1'))?.content).toMatchObject(
      { source: 'a1\nb\nc1' },
    );
  });

  it('never merges deletions, kind changes or conflicting scalar edits', () => {
    const base = text('x');
    expect(mergeBlocks(base, { ...base, deletedAt: 5 }, text('y'))).toBeNull();
    expect(mergeBlocks(base, { ...base, color: 'red' }, { ...base, color: 'blue' })).toBeNull();
    expect(mergeBlocks(base, text('y'), block({ kind: 'frame', title: 'f' }))).toBeNull();
    expect(mergeBlocks(base, { ...base, updatedAt: 9 }, { ...base, updatedAt: 7 })?.updatedAt).toBe(
      9,
    );
  });
});
