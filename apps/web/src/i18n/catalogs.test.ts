import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadLocale, messages, translate, useI18nStore } from './index';

beforeAll(() => loadLocale('en-US'));
import { BUILDER_TEMPLATES } from '../features/miniapps/runtime/fields';
import { CONVERTER_TARGETS, convert } from '../features/miniapps/runtime/text-operations';
import {
  displayExpression,
  displayNumber,
  evaluateExpression,
} from '../features/miniapps/runtime/calculator';
import { evaluateGrid } from '../features/miniapps/runtime/sheet';

function flatten(value: unknown, prefix = ''): Record<string, string> {
  if (typeof value === 'string') return { [prefix]: value };
  return Object.assign(
    {},
    ...Object.entries(value as Record<string, unknown>).map(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key),
    ),
  );
}
const initialLocale = useI18nStore.getState().locale;
afterEach(() => useI18nStore.setState({ locale: initialLocale }));

describe('complete translation catalogs', () => {
  it('keeps keys, plural variants and interpolation parameters consistent', () => {
    const pt = flatten(messages('pt-BR'));
    const en = flatten(messages('en-US'));
    expect(Object.keys(en).sort()).toEqual(Object.keys(pt).sort());
    for (const [key, text] of Object.entries(pt)) {
      const params = (value: string) => [...new Set(value.match(/\{\w+\}/g) ?? [])].sort();
      expect(Boolean(en[key]?.trim()), key).toBe(Boolean(text.trim()));
      expect(params(en[key]!), key).toEqual(params(text));
    }
  });

  it('uses plural rules in both languages', () => {
    expect(translate('en-US', 'tools.lineCount', { count: 1 })).toBe('1 line');
    expect(translate('en-US', 'tools.lineCount', { count: 2 })).toBe('2 lines');
    expect(translate('pt-BR', 'tools.lineCount', { count: 2 })).toBe('2 linhas');
  });

  it('updates module-level tool labels and new templates without changing stable field keys', () => {
    useI18nStore.setState({ locale: 'pt-BR' });
    expect(BUILDER_TEMPLATES[0]!.label).toBe('Controle de gastos');
    expect(CONVERTER_TARGETS[0]!.label).toBe('Formatar JSON');
    const keys = BUILDER_TEMPLATES[0]!.fields.map((field) => field.key);
    useI18nStore.setState({ locale: 'en-US' });
    expect(BUILDER_TEMPLATES[0]!.label).toBe('Expense tracker');
    expect(CONVERTER_TARGETS[0]!.label).toBe('Format JSON');
    expect(BUILDER_TEMPLATES[0]!.fields.map((field) => field.key)).toEqual(keys);
  });

  it('localizes runtime errors, spreadsheet cells and numeric displays', () => {
    useI18nStore.setState({ locale: 'en-US' });
    expect(evaluateExpression('1/0')).toEqual({ ok: false, error: 'Cannot divide by zero' });
    expect(convert('{', 'json')).toEqual({
      ok: false,
      error: 'Invalid JSON. Check the input syntax.',
    });
    expect(evaluateGrid([['=1/0']])[0]![0]!.value).toBe('#ERROR');
    expect(displayNumber(1234.5)).toBe('1,234.5');
    expect(displayExpression('1234.5+2')).toBe('1,234.5 + 2');
    useI18nStore.setState({ locale: 'pt-BR' });
    expect(displayNumber(1234.5)).toBe('1.234,5');
    expect(displayExpression('1234.5+2')).toBe('1.234,5 + 2');
  });
});
