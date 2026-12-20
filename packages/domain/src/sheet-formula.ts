export const SHEET_MAX_COLUMNS = 52;

export type SheetValue = number | string | boolean;

type Node =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'bool'; v: boolean }
  | { t: 'ref'; r: number; c: number }
  | { t: 'range'; r1: number; c1: number; r2: number; c2: number }
  | { t: 'neg'; e: Node }
  | { t: 'pct'; e: Node }
  | { t: 'bin'; op: string; a: Node; b: Node }
  | { t: 'call'; name: string; args: Node[] };

interface Token {
  k: 'num' | 'str' | 'ref' | 'id' | 'op';
  v: string;
}

const CELL = /^\$?([A-Za-z]{1,2})\$?([1-9]\d{0,6})/;
const IDENT = /^[A-Za-zÀ-ÿ_][A-Za-zÀ-ÿ0-9_.]*/;
const NUMBER = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;
const OPERATORS = [
  '<=',
  '>=',
  '<>',
  '=',
  '<',
  '>',
  '+',
  '-',
  '*',
  '/',
  '^',
  '&',
  '%',
  '(',
  ')',
  ';',
  ',',
  ':',
];

export function columnIndex(letters: string): number {
  let index = 0;
  for (const char of letters.toUpperCase()) index = index * 26 + (char.charCodeAt(0) - 64);
  return index - 1;
}

export function columnLetters(index: number): string {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const rest = source.slice(i);
    if (/^\s/.test(rest)) {
      i++;
      continue;
    }
    if (rest[0] === '"') {
      let value = '';
      let j = 1;
      for (;;) {
        if (j >= rest.length) throw new Error('Invalid formula');
        if (rest[j] === '"') {
          if (rest[j + 1] === '"') {
            value += '"';
            j += 2;
            continue;
          }
          break;
        }
        value += rest[j++];
      }
      tokens.push({ k: 'str', v: value });
      i += j + 1;
      continue;
    }
    const number = NUMBER.exec(rest);
    if (number) {
      tokens.push({ k: 'num', v: number[0] });
      i += number[0].length;
      continue;
    }
    const cell = CELL.exec(rest);
    if (cell && !/^[A-Za-zÀ-ÿ0-9_.(]/.test(rest.slice(cell[0].length))) {
      tokens.push({ k: 'ref', v: cell[0].replace(/\$/g, '').toUpperCase() });
      i += cell[0].length;
      continue;
    }
    const ident = IDENT.exec(rest);
    if (ident) {
      tokens.push({ k: 'id', v: ident[0] });
      i += ident[0].length;
      continue;
    }
    const op = OPERATORS.find((candidate) => rest.startsWith(candidate));
    if (!op) throw new Error('Invalid formula');
    tokens.push({ k: 'op', v: op });
    i += op.length;
  }
  return tokens;
}

function position(ref: string): { r: number; c: number } {
  const match = /^([A-Z]{1,2})(\d+)$/.exec(ref)!;
  return { r: Number(match[2]) - 1, c: columnIndex(match[1]!) };
}

const PRECEDENCE: Record<string, number> = {
  '=': 1,
  '<>': 1,
  '<': 1,
  '>': 1,
  '<=': 1,
  '>=': 1,
  '&': 2,
  '+': 3,
  '-': 3,
  '*': 4,
  '/': 4,
  '^': 5,
};

function parse(source: string): Node {
  const tokens = tokenize(source);
  let at = 0;
  const peek = () => tokens[at];
  const take = () => tokens[at++];
  const expectOp = (op: string) => {
    if (peek()?.k !== 'op' || peek()?.v !== op) throw new Error('Invalid formula');
    at++;
  };

  const primary = (): Node => {
    const token = take();
    if (!token) throw new Error('Invalid formula');
    if (token.k === 'num') return { t: 'num', v: Number(token.v) };
    if (token.k === 'str') return { t: 'str', v: token.v };
    if (token.k === 'ref') {
      const start = position(token.v);
      if (peek()?.k === 'op' && peek()?.v === ':') {
        at++;
        const endToken = take();
        if (endToken?.k !== 'ref') throw new Error('Invalid formula');
        const end = position(endToken.v);
        return {
          t: 'range',
          r1: Math.min(start.r, end.r),
          c1: Math.min(start.c, end.c),
          r2: Math.max(start.r, end.r),
          c2: Math.max(start.c, end.c),
        };
      }
      return { t: 'ref', ...start };
    }
    if (token.k === 'id') {
      const name = canonical(token.v);
      if (peek()?.k === 'op' && peek()?.v === '(') {
        at++;
        const args: Node[] = [];
        if (!(peek()?.k === 'op' && peek()?.v === ')')) {
          for (;;) {
            args.push(expression(0));
            if (peek()?.k === 'op' && (peek()?.v === ';' || peek()?.v === ',')) {
              at++;
              continue;
            }
            break;
          }
        }
        expectOp(')');
        if (args.length > 255) throw new Error('Invalid formula');
        return { t: 'call', name, args };
      }
      if (name === 'TRUE' || name === 'FALSE') return { t: 'bool', v: name === 'TRUE' };
      throw new Error('Invalid formula');
    }
    if (token.v === '(') {
      const inner = expression(0);
      expectOp(')');
      return inner;
    }
    if (token.v === '-') return { t: 'neg', e: unary() };
    if (token.v === '+') return unary();
    throw new Error('Invalid formula');
  };

  const unary = (): Node => {
    let node = primary();
    while (peek()?.k === 'op' && peek()?.v === '%') {
      at++;
      node = { t: 'pct', e: node };
    }
    return node;
  };

  const expression = (min: number): Node => {
    let left = unary();
    for (;;) {
      const token = peek();
      const precedence = token?.k === 'op' ? PRECEDENCE[token.v] : undefined;
      if (precedence === undefined || precedence < min) break;
      at++;
      const right = expression(token!.v === '^' ? precedence : precedence + 1);
      left = { t: 'bin', op: token!.v, a: left, b: right };
    }
    return left;
  };

  const tree = expression(0);
  if (at !== tokens.length) throw new Error('Invalid formula');
  return tree;
}

const ALIASES: Record<string, string> = {
  SOMA: 'SUM',
  MEDIA: 'AVERAGE',
  AVG: 'AVERAGE',
  CONT: 'COUNT',
  'CONT.NUM': 'COUNT',
  'CONT.VALORES': 'COUNTA',
  SE: 'IF',
  SEERRO: 'IFERROR',
  E: 'AND',
  OU: 'OR',
  NAO: 'NOT',
  ARRED: 'ROUND',
  RAIZ: 'SQRT',
  POTENCIA: 'POWER',
  RESTO: 'MOD',
  CONCATENAR: 'CONCATENATE',
  CONCAT: 'CONCATENATE',
  MAIUSCULA: 'UPPER',
  MINUSCULA: 'LOWER',
  'NUM.CARACT': 'LEN',
  ARRUMAR: 'TRIM',
  PROCV: 'VLOOKUP',
  SOMASE: 'SUMIF',
  'CONT.SE': 'COUNTIF',
  VERDADEIRO: 'TRUE',
  FALSO: 'FALSE',
};

function canonical(name: string): string {
  const plain = name.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();
  return ALIASES[plain] ?? plain;
}

export interface SheetContext {
  rows: number;
  read(row: number, column: number): string;
}

const BOOLEAN_TEXT = /^(TRUE|FALSE|VERDADEIRO|FALSO)$/i;

function fromCell(raw: string): SheetValue {
  const text = raw.trim();
  if (text === '') return '';
  if (Number.isFinite(Number(text))) return Number(text);
  if (BOOLEAN_TEXT.test(text)) return /^(TRUE|VERDADEIRO)$/i.test(text);
  return raw;
}

function toNumber(value: SheetValue): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value.trim() === '') return 0;
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error('Cell is not numeric');
  return number;
}

function toText(value: SheetValue): string {
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'number') return formatResult(value);
  return value;
}

function toBoolean(value: SheetValue): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (value.trim() === '') return false;
  if (BOOLEAN_TEXT.test(value.trim())) return /^(TRUE|VERDADEIRO)$/i.test(value.trim());
  throw new Error('Cell is not numeric');
}

function finite(value: number): number {
  if (!Number.isFinite(value)) throw new Error('Calculation limit');
  return value;
}

export function formatResult(value: number): string {
  return String(Number(value.toPrecision(15)));
}

function compare(a: SheetValue, b: SheetValue): number {
  const numeric = (v: SheetValue) => typeof v === 'number' || v === '' || typeof v === 'boolean';
  if (numeric(a) && numeric(b)) return toNumber(a) - toNumber(b);
  const left = toText(a).toLocaleLowerCase();
  const right = toText(b).toLocaleLowerCase();
  return left < right ? -1 : left > right ? 1 : 0;
}

function matcher(criterion: SheetValue): (value: SheetValue) => boolean {
  if (typeof criterion !== 'string')
    return (value) => value !== '' && compare(value, criterion) === 0;
  const match = /^(<=|>=|<>|=|<|>)?(.*)$/s.exec(criterion)!;
  const op = match[1] ?? '=';
  const target = fromCell(match[2]!);
  return (value) => {
    if (value === '' && target !== '') return op === '<>';
    const order = compare(value, target);
    switch (op) {
      case '<':
        return order < 0;
      case '>':
        return order > 0;
      case '<=':
        return order <= 0;
      case '>=':
        return order >= 0;
      case '<>':
        return order !== 0;
      default:
        return order === 0;
    }
  };
}

export function evaluateSheetFormula(source: string, context: SheetContext): string {
  const tree = parse(source);

  const cellValue = (r: number, c: number): SheetValue => {
    if (r < 0 || r >= context.rows || c < 0 || c >= SHEET_MAX_COLUMNS)
      throw new Error('Invalid cell');
    return fromCell(context.read(r, c));
  };

  const cells = (node: Node): SheetValue[][] => {
    if (node.t !== 'range') return [[value(node)]];
    if (node.r2 >= context.rows || node.c2 >= SHEET_MAX_COLUMNS) throw new Error('Invalid cell');
    const out: SheetValue[][] = [];
    for (let r = node.r1; r <= node.r2; r++) {
      const line: SheetValue[] = [];
      for (let c = node.c1; c <= node.c2; c++) line.push(cellValue(r, c));
      out.push(line);
    }
    return out;
  };

  const numbers = (args: Node[]): number[] =>
    args.flatMap((arg) =>
      arg.t === 'range'
        ? cells(arg)
            .flat()
            .filter((v): v is number => typeof v === 'number')
        : [toNumber(value(arg))],
    );

  const arity = (args: Node[], min: number, max = min) => {
    if (args.length < min || args.length > max) throw new Error('Invalid formula');
  };

  const call = (name: string, args: Node[]): SheetValue => {
    switch (name) {
      case 'SUM':
        return numbers(args).reduce((total, n) => total + n, 0);
      case 'AVERAGE': {
        const list = numbers(args);
        return list.length ? list.reduce((total, n) => total + n, 0) / list.length : 0;
      }
      case 'MIN': {
        const list = numbers(args);
        return list.length ? Math.min(...list) : 0;
      }
      case 'MAX': {
        const list = numbers(args);
        return list.length ? Math.max(...list) : 0;
      }
      case 'COUNT':
        return args.reduce(
          (total, arg) =>
            total +
            (arg.t === 'range'
              ? cells(arg)
                  .flat()
                  .filter((v) => typeof v === 'number').length
              : typeof value(arg) === 'number'
                ? 1
                : 0),
          0,
        );
      case 'COUNTA':
        return args.reduce(
          (total, arg) =>
            total +
            cells(arg)
              .flat()
              .filter((v) => v !== '').length,
          0,
        );
      case 'IF':
        arity(args, 2, 3);
        return toBoolean(value(args[0]!)) ? value(args[1]!) : args[2] ? value(args[2]) : false;
      case 'IFERROR':
        arity(args, 2);
        try {
          return value(args[0]!);
        } catch (error) {
          if (error instanceof Error && /circular|limit/i.test(error.message)) throw error;
          return value(args[1]!);
        }
      case 'AND':
      case 'OR': {
        const flags = args.flatMap((arg) =>
          cells(arg)
            .flat()
            .filter((v) => v !== '')
            .map(toBoolean),
        );
        if (!flags.length) throw new Error('Invalid formula');
        return name === 'AND' ? flags.every(Boolean) : flags.some(Boolean);
      }
      case 'NOT':
        arity(args, 1);
        return !toBoolean(value(args[0]!));
      case 'ROUND': {
        arity(args, 1, 2);
        const digits = args[1] ? Math.trunc(toNumber(value(args[1]))) : 0;
        const factor = 10 ** digits;
        const n = toNumber(value(args[0]!));
        return (Math.sign(n) * Math.round(Math.abs(n) * factor + Number.EPSILON)) / factor;
      }
      case 'ABS':
        arity(args, 1);
        return Math.abs(toNumber(value(args[0]!)));
      case 'SQRT': {
        arity(args, 1);
        const n = toNumber(value(args[0]!));
        if (n < 0) throw new Error('Invalid formula');
        return Math.sqrt(n);
      }
      case 'POWER':
        arity(args, 2);
        return finite(toNumber(value(args[0]!)) ** toNumber(value(args[1]!)));
      case 'MOD': {
        arity(args, 2);
        const divisor = toNumber(value(args[1]!));
        if (divisor === 0) throw new Error('Division by zero');
        const n = toNumber(value(args[0]!));
        return n - divisor * Math.floor(n / divisor);
      }
      case 'INT':
        arity(args, 1);
        return Math.floor(toNumber(value(args[0]!)));
      case 'CONCATENATE':
        return args.map((arg) => cells(arg).flat().map(toText).join('')).join('');
      case 'UPPER':
        arity(args, 1);
        return toText(value(args[0]!)).toLocaleUpperCase();
      case 'LOWER':
        arity(args, 1);
        return toText(value(args[0]!)).toLocaleLowerCase();
      case 'LEN':
        arity(args, 1);
        return [...toText(value(args[0]!))].length;
      case 'TRIM':
        arity(args, 1);
        return toText(value(args[0]!)).trim().replace(/\s+/g, ' ');
      case 'VLOOKUP': {
        arity(args, 3, 4);
        const wanted = value(args[0]!);
        if (args[1]!.t !== 'range') throw new Error('Invalid formula');
        const table = cells(args[1]!);
        const column = Math.trunc(toNumber(value(args[2]!)));
        if (column < 1 || column > (table[0]?.length ?? 0)) throw new Error('Invalid cell');
        const approximate = args[3] ? toBoolean(value(args[3])) : true;
        let found: SheetValue[] | undefined;
        for (const line of table) {
          const key = line[0]!;
          if (key === '') continue;
          const order = compare(key, wanted);
          if (order === 0) {
            found = line;
            break;
          }
          if (approximate) {
            if (order > 0) break;
            found = line;
          }
        }
        if (!found) throw new Error('Not found');
        return found[column - 1]!;
      }
      case 'SUMIF':
      case 'COUNTIF': {
        arity(args, 2, name === 'SUMIF' ? 3 : 2);
        if (args[0]!.t !== 'range') throw new Error('Invalid formula');
        const test = matcher(value(args[1]!));
        const source = cells(args[0]!);
        const sums = args[2] ? cells(args[2]) : source;
        let total = 0;
        source.forEach((line, r) =>
          line.forEach((v, c) => {
            if (!test(v)) return;
            if (name === 'COUNTIF') total++;
            else {
              const target = sums[r]?.[c];
              if (typeof target === 'number') total += target;
            }
          }),
        );
        return total;
      }
      default:
        throw new Error(`Unknown function: ${name}`);
    }
  };

  const value = (node: Node): SheetValue => {
    switch (node.t) {
      case 'num':
      case 'str':
      case 'bool':
        return node.v;
      case 'ref':
        return cellValue(node.r, node.c);
      case 'range':
        throw new Error('Invalid formula');
      case 'neg':
        return -toNumber(value(node.e));
      case 'pct':
        return toNumber(value(node.e)) / 100;
      case 'call':
        return call(node.name, node.args);
      case 'bin': {
        const a = value(node.a);
        const b = value(node.b);
        switch (node.op) {
          case '+':
            return finite(toNumber(a) + toNumber(b));
          case '-':
            return finite(toNumber(a) - toNumber(b));
          case '*':
            return finite(toNumber(a) * toNumber(b));
          case '/': {
            const divisor = toNumber(b);
            if (divisor === 0) throw new Error('Division by zero');
            return finite(toNumber(a) / divisor);
          }
          case '^':
            return finite(toNumber(a) ** toNumber(b));
          case '&':
            return toText(a) + toText(b);
          case '=':
            return compare(a, b) === 0;
          case '<>':
            return compare(a, b) !== 0;
          case '<':
            return compare(a, b) < 0;
          case '>':
            return compare(a, b) > 0;
          case '<=':
            return compare(a, b) <= 0;
          default:
            return compare(a, b) >= 0;
        }
      }
    }
  };

  const result = value(tree);
  return toText(result);
}
