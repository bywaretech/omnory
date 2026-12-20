import { beforeEach } from 'vitest';
import { useI18nStore } from '../../../i18n';
beforeEach(() => useI18nStore.setState({ locale: 'pt-BR' }));
import { describe, expect, it } from 'vitest';
import {
  cellErrorReason,
  cellName,
  clearRange,
  columnSummary,
  evaluateGrid,
  fillRange,
  fromTsv,
  lastFilledRow,
  move,
  pasteBlock,
  rangeSummary,
  readRange,
  removeColumn,
  removeRow,
  setCell,
  shiftFormula,
  toTsv,
} from './sheet';

describe('sheet model', () => {
  it('evaluates the whole grid once, flagging cycles and non-numeric references', () => {
    const results = evaluateGrid([
      ['2', '3', '=A1*B1'],
      ['=A2', 'texto', '=B2+1'],
    ]);
    expect(results[0]![2]).toEqual({ value: '6', error: false, numeric: true });
    expect(results[1]![0]!.error).toBe(true);
    expect(results[1]![2]!.value).toBe('#ERRO');
    expect(results[1]![1]).toEqual({ value: 'texto', error: false, numeric: false });
  });

  it('summarises a column like a spreadsheet status bar', () => {
    const results = evaluateGrid([['10'], ['=A1*2'], ['x'], ['']]);
    expect(columnSummary(results, 0)).toEqual({ filled: 3, count: 2, sum: 30, average: 15 });
  });

  it('moves the selection with the keyboard inside the grid bounds', () => {
    expect(move([0, 0], 'ArrowUp', false, 5, 5)).toEqual([0, 0]);
    expect(move([0, 0], 'Enter', false, 5, 5)).toEqual([1, 0]);
    expect(move([1, 0], 'Enter', true, 5, 5)).toEqual([0, 0]);
    expect(move([0, 4], 'Tab', false, 5, 5)).toEqual([0, 4]);
    expect(move([0, 2], 'Tab', true, 5, 5)).toEqual([0, 1]);
    expect(cellName([9, 2])).toBe('C10');
    expect(setCell([['a', 'b']], [0, 1], 'z')).toEqual([['a', 'z']]);
    expect(removeRow([['a'], ['b']], 0)).toEqual([['b']]);
    expect(removeColumn([['a', 'b']], 0)).toEqual([['b']]);
    expect(cellErrorReason([['=A1']], [0, 0])).toContain('circular');
    expect(cellErrorReason([['=1/0']], [0, 0])).toContain('zero');
  });
});

describe('sheet ranges and fill', () => {
  const rect = (top: number, left: number, bottom: number, right: number) => ({
    top,
    left,
    bottom,
    right,
  });

  it('shifts relative references and keeps absolute ones', () => {
    expect(shiftFormula('=SOMA(A1:B1)', 1, 0)).toBe('=SOMA(A2:B2)');
    expect(shiftFormula('=a1*$B$1+C$1+$D2', 2, 1)).toBe('=B3*$B$1+D$1+$D4');
    expect(shiftFormula('=MAX(A1:A3)', 0, 1)).toBe('=MAX(B1:B3)');
    expect(shiftFormula('=A1', -1, 0)).toBe('=#REF');
    expect(shiftFormula('texto A1', 3, 0)).toBe('texto A1');
  });

  it('fills a formula down every selected row, like dragging the fill handle', () => {
    const cells = [
      ['1', '2', '=SOMA(A1:B1)'],
      ['3', '4', ''],
      ['5', '6', ''],
    ];
    const filled = fillRange(cells, rect(0, 2, 0, 2), rect(0, 2, 2, 2));
    expect(filled.map((row) => row[2])).toEqual(['=SOMA(A1:B1)', '=SOMA(A2:B2)', '=SOMA(A3:B3)']);
    expect(evaluateGrid(filled).map((row) => row[2]!.value)).toEqual(['3', '7', '11']);
  });

  it('continues numeric series and copies text or single values', () => {
    const cells = [['1'], ['2'], [''], [''], ['x']];
    expect(fillRange(cells, rect(0, 0, 1, 0), rect(0, 0, 3, 0)).map((row) => row[0])).toEqual([
      '1',
      '2',
      '3',
      '4',
      'x',
    ]);
    expect(fillRange([['7', '', '']], rect(0, 0, 0, 0), rect(0, 0, 0, 2))[0]).toEqual([
      '7',
      '7',
      '7',
    ]);
  });

  it('pastes blocks with reference shifting and tiles across a larger selection', () => {
    const cells = [
      ['1', '=A1*2'],
      ['3', ''],
      ['5', ''],
    ];
    const pasted = pasteBlock(cells, [['=A1*2']], [1, 1], [0, 1], rect(1, 1, 2, 1));
    expect(pasted.cells.map((row) => row[1])).toEqual(['=A1*2', '=A2*2', '=A3*2']);
    expect(pasted.rect).toEqual(rect(1, 1, 2, 1));
    const grown = pasteBlock([['']], fromTsv('a\tb\r\nc\td\n'), [0, 0], null);
    expect(grown.cells).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(toTsv(readRange(grown.cells, rect(0, 0, 1, 1)))).toBe('a\tb\nc\td');
    expect(clearRange(grown.cells, rect(0, 0, 0, 1))[0]).toEqual(['', '']);
  });

  it('summarises a selection and finds where adjacent data ends', () => {
    const results = evaluateGrid([
      ['2', '4'],
      ['x', '=A1+B1'],
    ]);
    expect(rangeSummary(results, rect(0, 0, 1, 1))).toEqual({
      filled: 4,
      count: 3,
      sum: 12,
      average: 4,
    });
    expect(lastFilledRow([['1'], ['2'], ['3'], ['']], 0, 0)).toBe(2);
  });

  it('keeps long running totals fast and correct', () => {
    const cells = Array.from({ length: 600 }, (_, i) => [
      '1',
      i === 0 ? '=A1' : `=B${i}+A${i + 1}`,
    ]);
    const results = evaluateGrid(cells);
    expect(results[599]![1]!.value).toBe('600');
    expect(results.some((row) => row[1]!.error)).toBe(false);
  });
});
