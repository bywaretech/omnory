import { type Locale, useI18nStore } from '../../../i18n';
import { translator } from '../../../app/tr';
import {
  columnIndex,
  columnLetters,
  evaluateCell,
  evaluateSheet,
  SHEET_MAX_COLUMNS,
} from '@omnory/domain';

export const MAX_ROWS = 1000;
export const MAX_COLUMNS = SHEET_MAX_COLUMNS;

export type Position = readonly [row: number, column: number];

export const columnName = (column: number) => columnLetters(column);
export const cellName = ([row, column]: Position) => `${columnName(column)}${row + 1}`;

type CellResult = { value: string; error: boolean; numeric: boolean };

export function evaluateGrid(
  cells: readonly string[][],
  locale: Locale = useI18nStore.getState().locale,
): CellResult[][] {
  const tr = translator(locale);
  const computed = evaluateSheet(cells as string[][]);
  return cells.map((row, r) =>
    row.map((raw, c) => {
      if (!raw.startsWith('=')) return { value: raw, error: false, numeric: isNumeric(raw) };
      const value = computed[r]?.[c];
      if (value === undefined || value instanceof Error)
        return { value: tr('tools.cellError'), error: true, numeric: false };
      if (value === 'TRUE' || value === 'FALSE')
        return {
          value: tr(value === 'TRUE' ? 'tools.true' : 'tools.false'),
          error: false,
          numeric: false,
        };
      return { value, error: false, numeric: isNumeric(value) };
    }),
  );
}

const isNumeric = (value: string) => value.trim() !== '' && Number.isFinite(Number(value));

export function columnSummary(results: readonly CellResult[][], column: number) {
  const numbers = results
    .map((row) => row[column])
    .filter((cell) => cell?.numeric)
    .map((cell) => Number(cell!.value));
  const filled = results.filter((row) => (row[column]?.value ?? '').trim() !== '').length;
  const sum = numbers.reduce((total, n) => total + n, 0);
  return {
    filled,
    count: numbers.length,
    sum,
    average: numbers.length ? sum / numbers.length : null,
  };
}

export type MoveKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Enter' | 'Tab';

export function move(
  [row, column]: Position,
  key: MoveKey,
  shift: boolean,
  rows: number,
  columns: number,
): Position {
  const clampRow = (r: number) => Math.min(rows - 1, Math.max(0, r));
  const clampColumn = (c: number) => Math.min(columns - 1, Math.max(0, c));
  switch (key) {
    case 'ArrowUp':
      return [clampRow(row - 1), column];
    case 'ArrowDown':
      return [clampRow(row + 1), column];
    case 'ArrowLeft':
      return [row, clampColumn(column - 1)];
    case 'ArrowRight':
      return [row, clampColumn(column + 1)];
    case 'Enter':
      return [clampRow(row + (shift ? -1 : 1)), column];
    case 'Tab':
      return [row, clampColumn(column + (shift ? -1 : 1))];
  }
}

export function setCell(
  cells: readonly string[][],
  [row, column]: Position,
  value: string,
): string[][] {
  return cells.map((line, r) =>
    r === row ? line.map((v, c) => (c === column ? value : v)) : [...line],
  );
}

export function cellErrorReason(
  cells: readonly string[][],
  [row, column]: Position,
  locale: Locale = useI18nStore.getState().locale,
): string | null {
  const tr = translator(locale);
  const raw = cells[row]?.[column] ?? '';
  if (!raw.startsWith('=')) return null;
  try {
    evaluateCell(cells as string[][], row, column);
    return null;
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (/circular/i.test(message)) return tr('tools.circularReferenceInThisFormula');
    if (/zero/i.test(message)) return tr('tools.divisionByZero');
    if (/numeric/i.test(message)) return tr('tools.aReferencedCellContainsText');
    if (/invalid cell/i.test(message)) return tr('tools.referenceOutsideSpreadsheetBounds');
    if (/not found/i.test(message)) return tr('tools.lookupNotFound');
    if (/unknown function/i.test(message))
      return tr('tools.unknownFunction', { name: message.replace(/^.*:\s*/, '') });
    if (/limit/i.test(message)) return tr('tools.formulaIsTooComplexToCalculate');
    return tr('tools.invalidFormulaUseA1B1OrSumA1A5');
  }
}

export function removeRow(cells: readonly string[][], rowIndex: number): string[][] {
  if (cells.length <= 1) return cells.map((line) => [...line]);
  return cells.filter((_, r) => r !== rowIndex).map((line) => [...line]);
}

export function removeColumn(cells: readonly string[][], columnIndex: number): string[][] {
  if ((cells[0]?.length ?? 0) <= 1) return cells.map((line) => [...line]);
  return cells.map((line) => line.filter((_, c) => c !== columnIndex));
}

export const formatNumber = (value: number) =>
  value.toLocaleString(useI18nStore.getState().locale, { maximumFractionDigits: 4 });

export interface Rect {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

export const rectOf = (a: Position, b: Position): Rect => ({
  top: Math.min(a[0], b[0]),
  left: Math.min(a[1], b[1]),
  bottom: Math.max(a[0], b[0]),
  right: Math.max(a[1], b[1]),
});

export const inRect = (rect: Rect, row: number, column: number) =>
  row >= rect.top && row <= rect.bottom && column >= rect.left && column <= rect.right;

export const rectSize = (rect: Rect) => ({
  rows: rect.bottom - rect.top + 1,
  columns: rect.right - rect.left + 1,
});

export const rectName = (rect: Rect) => {
  const start = cellName([rect.top, rect.left]);
  const end = cellName([rect.bottom, rect.right]);
  return start === end ? start : `${start}:${end}`;
};

const REFERENCE = /(?<![A-Za-z0-9_])(\$?)([A-Za-z]{1,2})(\$?)([1-9]\d*)(?![A-Za-z0-9_(])/g;

export function shiftFormula(raw: string, rows: number, columns: number): string {
  if (!raw.startsWith('=') || (rows === 0 && columns === 0)) return raw;
  return raw
    .split(/("(?:[^"]|"")*")/)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(
            REFERENCE,
            (_, fixedColumn: string, letters: string, fixedRow: string, digits: string) => {
              const column = columnIndex(letters) + (fixedColumn ? 0 : columns);
              const row = Number(digits) - 1 + (fixedRow ? 0 : rows);
              if (column < 0 || column >= MAX_COLUMNS || row < 0 || row >= MAX_ROWS) return '#REF';
              return `${fixedColumn}${columnName(column)}${fixedRow}${row + 1}`;
            },
          ),
    )
    .join('');
}

function seriesStep(values: readonly string[]): number | null {
  if (values.length < 2 || !values.every(isNumeric)) return null;
  const numbers = values.map(Number);
  const step = numbers[1]! - numbers[0]!;
  return numbers.every((n, i) => i === 0 || Math.abs(n - numbers[i - 1]! - step) < 1e-9)
    ? step
    : null;
}

export function fillRange(cells: readonly string[][], source: Rect, target: Rect): string[][] {
  const out = cells.map((line) => [...line]);
  const { rows: height, columns: width } = rectSize(source);
  const vertical = target.bottom > source.bottom || target.top < source.top;
  for (let r = target.top; r <= target.bottom; r++) {
    for (let c = target.left; c <= target.right; c++) {
      if (inRect(source, r, c) || !out[r] || c >= out[r]!.length) continue;
      const offset = vertical ? r - source.top : c - source.left;
      const span = vertical ? height : width;
      const index = ((offset % span) + span) % span;
      const fromRow = vertical ? source.top + index : r;
      const fromColumn = vertical ? c : source.left + index;
      const line = vertical
        ? Array.from({ length: height }, (_, i) => cells[source.top + i]?.[c] ?? '')
        : Array.from({ length: width }, (_, i) => cells[r]?.[source.left + i] ?? '');
      const step = seriesStep(line);
      if (step !== null) {
        const last = Number(line[line.length - 1]);
        const distance = vertical ? r - source.bottom : c - source.right;
        const value = distance > 0 ? last + step * distance : Number(line[0]) + step * offset;
        out[r]![c] = String(Number(value.toFixed(10)));
        continue;
      }
      const raw = cells[fromRow]?.[fromColumn] ?? '';
      out[r]![c] = shiftFormula(raw, r - fromRow, c - fromColumn);
    }
  }
  return out;
}

export function readRange(cells: readonly string[][], rect: Rect): string[][] {
  return Array.from({ length: rect.bottom - rect.top + 1 }, (_, i) =>
    Array.from(
      { length: rect.right - rect.left + 1 },
      (_, j) => cells[rect.top + i]?.[rect.left + j] ?? '',
    ),
  );
}

export function clearRange(cells: readonly string[][], rect: Rect): string[][] {
  return cells.map((line, r) => line.map((value, c) => (inRect(rect, r, c) ? '' : value)));
}

export function pasteBlock(
  cells: readonly string[][],
  block: readonly (readonly string[])[],
  at: Position,
  origin: Position | null,
  fill: Rect | null = null,
): { cells: string[][]; rect: Rect } {
  const height = block.length;
  const width = Math.max(1, ...block.map((line) => line.length));
  const area =
    fill && rectSize(fill).rows % height === 0 && rectSize(fill).columns % width === 0
      ? fill
      : { top: at[0], left: at[1], bottom: at[0] + height - 1, right: at[1] + width - 1 };
  const rowsNeeded = Math.min(MAX_ROWS, area.bottom + 1);
  const columnsNeeded = Math.min(MAX_COLUMNS, Math.max(cells[0]?.length ?? 0, area.right + 1));
  const out = Array.from({ length: Math.max(cells.length, rowsNeeded) }, (_, r) =>
    Array.from({ length: columnsNeeded }, (_, c) => cells[r]?.[c] ?? ''),
  );
  for (let r = area.top; r <= Math.min(area.bottom, MAX_ROWS - 1); r++) {
    for (let c = area.left; c <= Math.min(area.right, MAX_COLUMNS - 1); c++) {
      const i = (r - area.top) % height;
      const j = (c - area.left) % width;
      const raw = block[i]?.[j] ?? '';
      out[r]![c] = origin ? shiftFormula(raw, r - (origin[0] + i), c - (origin[1] + j)) : raw;
    }
  }
  return {
    cells: out,
    rect: {
      top: area.top,
      left: area.left,
      bottom: Math.min(area.bottom, MAX_ROWS - 1),
      right: Math.min(area.right, MAX_COLUMNS - 1),
    },
  };
}

export const toTsv = (block: readonly (readonly string[])[]) =>
  block.map((line) => line.map((value) => value.replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');

export const fromTsv = (text: string) =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/\n$/, '')
    .split('\n')
    .map((line) => line.split('\t'));

export function rangeSummary(results: readonly CellResult[][], rect: Rect) {
  const numbers: number[] = [];
  let filled = 0;
  for (let r = rect.top; r <= rect.bottom; r++)
    for (let c = rect.left; c <= rect.right; c++) {
      const cell = results[r]?.[c];
      if (!cell || cell.value.trim() === '') continue;
      filled++;
      if (cell.numeric) numbers.push(Number(cell.value));
    }
  const sum = numbers.reduce((total, n) => total + n, 0);
  return {
    filled,
    count: numbers.length,
    sum,
    average: numbers.length ? sum / numbers.length : null,
  };
}

export function lastFilledRow(cells: readonly string[][], column: number, from: number): number {
  let row = from;
  while (row + 1 < cells.length && (cells[row + 1]?.[column] ?? '').trim() !== '') row++;
  return row;
}
