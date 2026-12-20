import { describe, expect, it } from 'vitest';
import type { TableContent } from './content';
import { orderedTableRows } from './table';
import { contentSchema } from './schemas';

const content: TableContent = {
  kind: 'table',
  header: true,
  rows: [
    ['Nome', 'Valor'],
    ['Bia', '10,50'],
    ['Álvaro', '2,00'],
    ['Ana', '1.200,50'],
    ['Empate', '2,00'],
    ['Sem valor', ''],
    ['Inválido', '2x'],
  ],
};

describe('table presentation order', () => {
  it('sorts locale numbers, pins the header, keeps ties stable and puts missing values last', () => {
    const table: TableContent = {
      ...content,
      sort: { column: 1, direction: 'asc', mode: 'number', locale: 'pt-BR' },
    };
    expect(orderedTableRows(table).map((r) => r.sourceIndex)).toEqual([0, 2, 4, 1, 3, 5, 6]);
    expect(
      orderedTableRows({ ...table, sort: { ...table.sort!, direction: 'desc' } }).map(
        (r) => r.sourceIndex,
      ),
    ).toEqual([0, 3, 1, 2, 4, 5, 6]);
    expect(table.rows).toBe(content.rows);
    expect(table.rows[1]?.[0]).toBe('Bia');
  });
  it('handles English decimal values and sorts without a header', () => {
    const table: TableContent = {
      kind: 'table',
      header: false,
      rows: [['1,200.50'], ['2.00'], ['10.50']],
      sort: { column: 0, direction: 'asc', mode: 'number', locale: 'en-US' },
    };
    expect(orderedTableRows(table).map((r) => r.cells[0])).toEqual(['2.00', '10.50', '1,200.50']);
  });
  it('uses a locale collator for text, restores source order and accepts older payloads', () => {
    const sorted: TableContent = {
      ...content,
      sort: { column: 0, direction: 'asc', mode: 'text', locale: 'pt-BR' },
    };
    expect(orderedTableRows(sorted)[1]?.cells[0]).toBe('Álvaro');
    expect(orderedTableRows({ ...sorted, sort: null }).map((r) => r.cells)).toEqual(content.rows);
    expect(contentSchema.safeParse(content).success).toBe(true);
    expect(
      contentSchema.safeParse({ ...sorted, sort: { ...sorted.sort, column: -1 } }).success,
    ).toBe(false);
  });
});
