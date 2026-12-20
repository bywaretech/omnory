import { describe, expect, it } from 'vitest';
import { makeBlock } from '@omnory/test-fixtures';
import { createMiniApp } from './engine';
import { slugifyFieldKey } from './fields';
import { listLiveCandidates, readLiveFromBlocks } from './live';

describe('live object & field helpers', () => {
  it('slugifies Brazilian field labels into safe unique keys', () => {
    const taken = new Set(['valor']);
    expect(slugifyFieldKey('Preço unitário', taken)).toBe('preco_unitario');
    expect(slugifyFieldKey('Valor', taken)).toBe('valor_2');
    expect(slugifyFieldKey('123 !!!', taken)).toBe('campo');
  });

  it('reads numeric values from checklists, trackers, and calculators while excluding other live apps', () => {
    const self = makeBlock(createMiniApp('live', 'Indicador'));
    const tracker = makeBlock(
      createMiniApp('tracker', 'Despesas', {
        fields: [{ key: 'valor', label: 'Valor', type: 'number', required: false }],
        rows: [{ valor: 40 }, { valor: 60 }],
      }),
    );
    const otherLive = makeBlock(createMiniApp('live', 'Outro Live'));
    const checklist = makeBlock({
      kind: 'checklist',
      title: 'Tarefas',
      items: [
        { id: '1', text: 'A', done: true },
        { id: '2', text: 'B', done: false },
      ],
    });
    const blocks = new Map([
      [self.id, self],
      [tracker.id, tracker],
      [otherLive.id, otherLive],
      [checklist.id, checklist],
    ]);

    const candidates = listLiveCandidates(blocks, self.id);
    expect(candidates.map((c) => c.id)).toContain(tracker.id);
    expect(candidates.map((c) => c.id)).toContain(checklist.id);
    expect(candidates.map((c) => c.id)).not.toContain(otherLive.id);

    expect(readLiveFromBlocks(blocks, tracker.id, 'valor * 1.1')).toMatchObject({
      state: 'ok',
      source: 100,
      value: 110,
    });
    expect(readLiveFromBlocks(blocks, checklist.id, 'valor')).toMatchObject({
      state: 'ok',
      source: 1,
      value: 1,
    });
  });
});
