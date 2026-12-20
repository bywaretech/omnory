import type { TableContent } from './content';

export interface TableSort {
  column: number;
  direction: 'asc' | 'desc';
  mode: 'text' | 'number';
  locale: 'pt-BR' | 'en-US';
}

function numberValue(value: string, locale: TableSort['locale']): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const group = locale === 'pt-BR' ? '.' : ',';
  const decimal = locale === 'pt-BR' ? ',' : '.';
  const integer = trimmed.split(decimal)[0]!;
  const groupedInteger =
    locale === 'pt-BR' ? /^[+-]?\d{1,3}(?:\.\d{3})+$/ : /^[+-]?\d{1,3}(?:,\d{3})+$/;
  if (integer.includes(group) && !groupedInteger.test(integer)) return null;
  const normalized = trimmed.replaceAll(group, '').replace(decimal, '.');
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return null;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

export function orderedTableRows(
  content: TableContent,
): { cells: string[]; sourceIndex: number }[] {
  const rows = content.rows.map((cells, sourceIndex) => ({ cells, sourceIndex }));
  const sort = content.sort;
  if (!sort || sort.column < 0 || !Number.isInteger(sort.column)) return rows;
  const header = content.header ? rows.slice(0, 1) : [];
  const body = content.header ? rows.slice(1) : rows;
  const collator = new Intl.Collator(sort.locale, { sensitivity: 'base' });
  const keyed = body.map((row) => ({
    ...row,
    value:
      sort.mode === 'number'
        ? numberValue(row.cells[sort.column] ?? '', sort.locale)
        : (row.cells[sort.column] ?? '').trim() || null,
  }));
  keyed.sort((a, b) => {
    if (a.value === null) return b.value === null ? a.sourceIndex - b.sourceIndex : 1;
    if (b.value === null) return -1;
    const compared =
      typeof a.value === 'number' && typeof b.value === 'number'
        ? a.value - b.value
        : collator.compare(String(a.value), String(b.value));
    return compared * (sort.direction === 'asc' ? 1 : -1) || a.sourceIndex - b.sourceIndex;
  });
  return [...header, ...keyed.map(({ cells, sourceIndex }) => ({ cells, sourceIndex }))];
}
