import { evaluateSheetFormula, SHEET_MAX_COLUMNS } from './sheet-formula';
import { z } from 'zod/mini';
z.config({ jitless: true });
export const miniAppIdSchema = z.enum([
  'form',
  'calculator',
  'tracker',
  'sheets',
  'code-studio',
  'live',
  'automation',
  'converter',
]);
export type MiniAppId = z.infer<typeof miniAppIdSchema>;
const text = (max: number) => z.string().check(z.maxLength(max));
const label = (max: number) => z.string().check(z.trim(), z.minLength(1), z.maxLength(max));
const fieldKey = z.string().check(z.regex(/^[a-z][a-z0-9_]{0,31}$/));
const list = <T extends z.ZodMiniType>(item: T, max: number) =>
  z._default(z.array(item).check(z.maxLength(max)), () => []);
export const miniAppMetadataSchema = z.object({
  id: z.string().check(z.minLength(1), z.maxLength(80)),
  schemaVersion: z.int().check(z.gte(1), z.lte(100000)),
  title: label(120),
});
export type MiniAppMetadata = z.infer<typeof miniAppMetadataSchema>;
const field = z.object({
  key: fieldKey,
  label: label(80),
  type: z.enum(['text', 'number', 'date', 'checkbox']),
  required: z.boolean(),
});
export const miniAppDocumentSchema = z
  .object({
    fields: list(field, 100),
    rows: list(z.record(text(80), z.union([text(100000), z.number(), z.boolean()])), 1000),
    expression: z._default(text(2000), ''),
    source: z._default(text(1000000), ''),
    steps: list(
      z.enum([
        'uppercase',
        'lowercase',
        'trim',
        'sort',
        'deduplicate',
        'remove_empty',
        'reverse',
        'number_lines',
        'join_comma',
      ]),
      20,
    ),
    target: z._default(
      z.enum([
        'json',
        'json_minify',
        'csv',
        'csv_to_json',
        'uppercase',
        'lowercase',
        'trim',
        'sort',
        'deduplicate',
        'remove_empty',
        'number_lines',
      ]),
      'json',
    ),
    cells: list(z.array(text(10000)).check(z.maxLength(SHEET_MAX_COLUMNS)), 1000),
    files: list(
      z.object({ name: z.string().check(z.minLength(1), z.maxLength(120)), source: text(1000000) }),
      100,
    ),
    bindings: list(z.object({ name: fieldKey, blockId: z.uuid() }), 50),
  })
  .check(
    z.superRefine((data, ctx) => {
      if (JSON.stringify(data).length > 2_000_000)
        ctx.addIssue({ code: 'custom', message: 'Limite de 2 MB por aplicativo.' });
      if (new Set(data.fields.map((f) => f.key)).size !== data.fields.length)
        ctx.addIssue({ code: 'custom', message: 'Duplicate field keys' });
    }),
  );
export type MiniAppDocument = z.infer<typeof miniAppDocumentSchema>;

export function evaluateFormula(expression: string, values: Record<string, number> = {}): number {
  if (expression.length > 2000) throw new Error('Formula too long');
  const tokens =
    expression.match(/(?:\d+(?:\.\d*)?|\.\d+)|[a-zA-Z][a-zA-Z0-9_]*|[()+*/%-]|\S/g) ?? [];
  let pos = 0,
    steps = 0;
  function primary(): number {
    if (++steps > 1000) throw new Error('Formula limit');
    const token = tokens[pos++];
    if (token === '+') return primary();
    if (token === '-') return -primary();
    if (token === '(') {
      const result = sum();
      if (tokens[pos++] !== ')') throw new Error('Missing )');
      return result;
    }
    if (token && /^\d|^\.\d/.test(token)) return Number(token);
    if (token && Object.hasOwn(values, token)) return values[token]!;
    throw new Error(`Unknown value: ${token ?? ''}`);
  }
  function product(): number {
    let value = primary();
    while (['*', '/', '%'].includes(tokens[pos] ?? '')) {
      const op = tokens[pos++],
        rhs = primary();
      if ((op === '/' || op === '%') && rhs === 0) throw new Error('Division by zero');
      value = op === '*' ? value * rhs : op === '/' ? value / rhs : value % rhs;
    }
    return value;
  }
  function sum(): number {
    let value = product();
    while (tokens[pos] === '+' || tokens[pos] === '-') {
      const op = tokens[pos++],
        rhs = product();
      value = op === '+' ? value + rhs : value - rhs;
    }
    return value;
  }
  const result = sum();
  if (pos !== tokens.length || !Number.isFinite(result)) throw new Error('Invalid formula');
  return result;
}

interface Evaluation {
  visiting: Set<string>;
  budget: { remaining: number };
  memo: Map<string, string>;
}

const SHEET_BUDGET = 200_000;
const SHEET_DEPTH = 256;

export function evaluateCell(
  cells: string[][],
  row: number,
  col: number,
  visiting = new Set<string>(),
  budget = { remaining: SHEET_BUDGET },
  memo = new Map<string, string>(),
): string {
  return evaluateIn(cells, row, col, { visiting, budget, memo });
}

export function evaluateSheet(cells: string[][]): (string | Error)[][] {
  const memo = new Map<string, string>();
  const run = (r: number, c: number) => {
    try {
      return evaluateIn(cells, r, c, {
        visiting: new Set(),
        budget: { remaining: SHEET_BUDGET },
        memo,
      });
    } catch (error) {
      return error instanceof Error ? error : new Error(String(error));
    }
  };
  for (let r = cells.length - 1; r >= 0; r--)
    for (let c = (cells[r]?.length ?? 0) - 1; c >= 0; c--) run(r, c);
  return cells.map((line, r) => line.map((_, c) => run(r, c)));
}

function evaluateIn(cells: string[][], row: number, col: number, context: Evaluation): string {
  const key = `${row}:${col}`;
  const known = context.memo.get(key);
  if (known !== undefined) return known;
  if (--context.budget.remaining < 0) throw new Error('Calculation limit');
  if (context.visiting.has(key)) throw new Error('Circular reference');
  if (context.visiting.size > SHEET_DEPTH) throw new Error('Calculation limit');
  const value = cells[row]?.[col] ?? '';
  if (!value.startsWith('=')) return value;
  const visiting = new Set(context.visiting).add(key);
  const result = evaluateSheetFormula(value.slice(1), {
    rows: cells.length,
    read: (r, c) => evaluateIn(cells, r, c, { ...context, visiting }),
  });
  context.memo.set(key, result);
  return result;
}
