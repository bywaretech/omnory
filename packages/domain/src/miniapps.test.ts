import { describe, expect, it } from 'vitest';
import { evaluateCell, evaluateFormula, evaluateSheet, miniAppDocumentSchema } from './miniapps';
describe('miniapp calculation boundary', () => {
  it('evaluates arithmetic and named inputs without executable JavaScript', () => {
    expect(evaluateFormula('(hours * rate) + 10', { hours: 4, rate: 25 })).toBe(110);
    for (const value of [
      'globalThis.alert(1)',
      'constructor.constructor(1)',
      '1/0',
      'missing+1',
      '2**3',
    ])
      expect(() => evaluateFormula(value)).toThrow();
  });
  it('resolves spreadsheet cells and rejects cycles and exponential dependency work', () => {
    expect(evaluateCell([['3', '4', '=A1*B1']], 0, 2)).toBe('12');
    expect(
      evaluateCell(
        [
          ['10', '=SOMA(A1:A3)'],
          ['20', '=MEDIA(A1:A3)'],
          ['30', '=MAX(A1:A3)+MIN(A1:A3)+CONT(A1:A3)'],
        ],
        0,
        1,
      ),
    ).toBe('60');
    expect(
      evaluateCell(
        [
          ['10', '=SOMA(A1:A3)'],
          ['20', '=MEDIA(A1:A3)'],
          ['30', '=MAX(A1:A3)+MIN(A1:A3)+CONT(A1:A3)'],
        ],
        1,
        1,
      ),
    ).toBe('20');
    expect(
      evaluateCell(
        [
          ['10', '=SOMA(A1:A3)'],
          ['20', '=MEDIA(A1:A3)'],
          ['30', '=MAX(A1:A3)+MIN(A1:A3)+CONT(A1:A3)'],
        ],
        2,
        1,
      ),
    ).toBe('43');
    expect(() => evaluateCell([['=B1', '=A1']], 0, 0)).toThrow();
    const cells = Array.from({ length: 40 }, (_, i) => [i === 39 ? '1' : `=A${i + 2}+A${i + 2}`]);
    expect(evaluateCell(cells, 0, 0)).toBe(String(2 ** 39));
    const upward = Array.from({ length: 1000 }, (_, i) => [i === 999 ? '1' : `=A${i + 2}+1`]);
    expect(evaluateSheet(upward)[0]![0]).toBe('1000');
    expect(() => evaluateCell(upward, 0, 0)).toThrow(/limit/);
  });
  it('validates user app data and unique field identities', () => {
    expect(
      miniAppDocumentSchema.safeParse({
        fields: [{ key: 'unsafe.path', label: 'x', type: 'text', required: false }],
      }).success,
    ).toBe(false);
    const field = { key: 'value', label: 'Value', type: 'number', required: false };
    expect(miniAppDocumentSchema.safeParse({ fields: [field, field] }).success).toBe(false);
    expect(miniAppDocumentSchema.parse({}).rows).toEqual([]);
  });
});
