import { type Locale, useI18nStore } from '../../../i18n';
import { translator } from '../../../app/tr';
import { evaluateFormula } from '@omnory/domain';

export type CalcKey =
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '.'
  | '+'
  | '-'
  | '*'
  | '/'
  | '%'
  | 'sign'
  | 'back'
  | 'clear'
  | '=';

export interface CalcState {
  expression: string;
  evaluated: boolean;
}

type CalcResult = { ok: true; value: number } | { ok: false; error: string };

const OPERATORS = new Set(['+', '-', '*', '/']);
const MAX_LENGTH = 120;
const TAIL_NUMBER = /(\d+\.?\d*|\.\d+)$/;

const isOperator = (char: string | undefined) => char !== undefined && OPERATORS.has(char);

function unaryAt(expression: string, index: number): boolean {
  return expression[index] === '-' && (index === 0 || isOperator(expression[index - 1]));
}

export function evaluateExpression(
  expression: string,
  locale: Locale = useI18nStore.getState().locale,
): CalcResult | null {
  const tr = translator(locale);
  const trimmed = expression.replace(/[+\-*/]+$/, '');
  if (!trimmed || !/\d/.test(trimmed)) return null;
  try {
    const value = evaluateFormula(trimmed);
    return Number.isFinite(value)
      ? { ok: true, value: roundFloat(value) }
      : { ok: false, error: tr('tools.undefinedResult') };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error && /zero/i.test(error.message)
          ? tr('tools.cannotDivideByZero')
          : tr('tools.incompleteCalculation'),
    };
  }
}

export const roundFloat = (value: number) => Number.parseFloat(value.toPrecision(15));

export function press(state: CalcState, key: CalcKey): CalcState {
  const { expression, evaluated } = state;
  if (key === 'clear') return { expression: '', evaluated: false };
  if (key === 'back')
    return { expression: evaluated ? '' : expression.slice(0, -1), evaluated: false };
  if (key === '=') {
    const result = evaluateExpression(expression);
    return result?.ok ? { expression: String(result.value), evaluated: true } : state;
  }
  if (expression.length >= MAX_LENGTH && key !== 'sign' && key !== '%') return state;

  if (/\d/.test(key)) {
    const base = evaluated ? '' : expression;
    const tail = TAIL_NUMBER.exec(base)?.[0];
    if (tail === '0') return { expression: base.slice(0, -1) + key, evaluated: false };
    return { expression: base + key, evaluated: false };
  }
  if (key === '.') {
    const base = evaluated ? '' : expression;
    const tail = TAIL_NUMBER.exec(base)?.[0];
    if (tail?.includes('.')) return state;
    return { expression: base + (tail ? '.' : '0.'), evaluated: false };
  }
  if (OPERATORS.has(key)) {
    if (!expression) return key === '-' ? { expression: '-', evaluated: false } : state;
    const last = expression.at(-1);
    if (isOperator(last)) {
      if (expression.length === 1) return state;
      return { expression: expression.slice(0, -1) + key, evaluated: false };
    }
    if (last === '.') return { expression: expression.slice(0, -1) + key, evaluated: false };
    return { expression: expression + key, evaluated: false };
  }
  const match = TAIL_NUMBER.exec(expression);
  if (!match) return state;
  const start = match.index;
  const number = match[0];
  if (key === '%') {
    const value = roundFloat(Number(number) / 100);
    return { expression: expression.slice(0, start) + String(value), evaluated: false };
  }
  if (unaryAt(expression, start - 1))
    return { expression: expression.slice(0, start - 1) + number, evaluated: false };
  return { expression: `${expression.slice(0, start)}-${number}`, evaluated: false };
}

const SYMBOLS: Record<string, string> = { '*': '×', '/': '÷', '-': '−', '+': '+' };

function formatNumberToken(token: string): string {
  const [integer = '', decimals] = token.split('.');
  const portuguese = useI18nStore.getState().locale === 'pt-BR';
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, portuguese ? '.' : ',');
  return decimals === undefined ? grouped : `${grouped}${portuguese ? ',' : '.'}${decimals}`;
}

export function displayExpression(expression: string): string {
  const parts: string[] = [];
  for (const match of expression.matchAll(/\d+\.?\d*|\.\d+|[+\-*/]/g)) {
    const token = match[0];
    if (!OPERATORS.has(token)) parts.push(formatNumberToken(token));
    else if (token === '-' && unaryAt(expression, match.index)) parts.push('−');
    else parts.push(` ${SYMBOLS[token]} `);
  }
  return parts.join('').replace(/\s+/g, ' ').trim();
}

export function displayNumber(value: number): string {
  if (Math.abs(value) >= 1e15 || (value !== 0 && Math.abs(value) < 1e-9))
    return value
      .toExponential(8)
      .replace('.', useI18nStore.getState().locale === 'pt-BR' ? ',' : '.')
      .replace(/0+e/, 'e')
      .replace(/([.,])e/, 'e');
  return value.toLocaleString(useI18nStore.getState().locale, { maximumFractionDigits: 10 });
}

export function keyFromEvent(event: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
}): CalcKey | null {
  if (event.metaKey || event.ctrlKey || event.altKey) return null;
  const key = event.key;
  if (/^\d$/.test(key)) return key as CalcKey;
  if (key === ',' || key === '.') return '.';
  if (key === '+' || key === '-' || key === '*' || key === '/' || key === '%') return key;
  if (key === 'x' || key === 'X') return '*';
  if (key === 'Enter' || key === '=') return '=';
  if (key === 'Backspace') return 'back';
  if (key === 'Delete' || key === 'c' || key === 'C') return 'clear';
  return null;
}
