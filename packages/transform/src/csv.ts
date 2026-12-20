export type Delimiter = ',' | ';' | '\t';

export function parseDelimited(input: string, delimiter: Delimiter): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const text = input.replace(/\r\n?/g, '\n');
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += char;
      continue;
    }
    if (char === '"' && field.length === 0) quoted = true;
    else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += char;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export function detectDelimited(input: string): { delimiter: Delimiter; rows: string[][] } | null {
  const text = input.trim();
  if (text.length === 0 || text.length > 5_000_000) return null;
  const lines = text.split(/\r?\n/).slice(0, 50);
  if (lines.length < 2) return null;
  for (const delimiter of ['\t', ',', ';'] as const) {
    const rows = parseDelimited(text, delimiter);
    const widths = rows.slice(0, 50).map((r) => r.length);
    const first = widths[0] ?? 0;
    if (first < 2) continue;
    const consistent = widths.filter((w) => w === first).length / widths.length;
    if (consistent >= 0.9 && (delimiter === '\t' || rows.length >= 2)) {
      return { delimiter, rows: rows.map((r) => normalizeWidth(r, first)) };
    }
  }
  return null;
}

function normalizeWidth(row: string[], width: number): string[] {
  if (row.length === width) return row;
  return row.length > width
    ? row.slice(0, width)
    : [...row, ...Array<string>(width - row.length).fill('')];
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function guardFormula(cell: string): string {
  return FORMULA_PREFIX.test(cell) ? `'${cell}` : cell;
}

export function stringifyDelimited(
  rows: readonly (readonly string[])[],
  delimiter: Delimiter,
  options: { guardFormulas: boolean } = { guardFormulas: true },
): string {
  return rows
    .map((row) =>
      row
        .map((raw) => {
          const cell = options.guardFormulas ? guardFormula(raw) : raw;
          return /["\n\r]/.test(cell) || cell.includes(delimiter)
            ? `"${cell.replace(/"/g, '""')}"`
            : cell;
        })
        .join(delimiter),
    )
    .join('\r\n');
}

export function rowsToObjects(rows: readonly (readonly string[])[]): Record<string, string>[] {
  const [header, ...body] = rows;
  if (!header) return [];
  const keys = header.map((key, i) => key.trim() || `col${i + 1}`);
  return body.map((row) => Object.fromEntries(keys.map((key, i) => [key, row[i] ?? ''])));
}

export function objectsToRows(input: unknown): string[][] | null {
  if (!Array.isArray(input) || input.length === 0) return null;
  if (!input.every((item) => typeof item === 'object' && item !== null && !Array.isArray(item)))
    return null;
  const keys = [...new Set(input.flatMap((item) => Object.keys(item as object)))];
  return [
    keys,
    ...input.map((item) =>
      keys.map((key) => {
        const value = (item as Record<string, unknown>)[key];
        if (value === null || value === undefined) return '';
        return typeof value === 'object' ? JSON.stringify(value) : String(value);
      }),
    ),
  ];
}
