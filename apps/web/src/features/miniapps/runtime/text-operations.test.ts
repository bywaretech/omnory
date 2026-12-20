import { beforeEach } from 'vitest';
import { useI18nStore } from '../../../i18n';
beforeEach(() => useI18nStore.setState({ locale: 'pt-BR' }));
import { describe, expect, it } from 'vitest';
import { applyOperation, convert, runFlow, runFlowDetailed, textStats } from './text-operations';

describe('mini app text operations', () => {
  it('applies each line operation and chains them in a flow', () => {
    expect(applyOperation('  b \n a', 'trim')).toBe('b\na');
    expect(applyOperation('é\nb\na', 'sort')).toBe('a\nb\né');
    expect(applyOperation('x\nx\ny', 'deduplicate')).toBe('x\ny');
    expect(applyOperation('a\n\n  \nb', 'remove_empty')).toBe('a\nb');
    expect(applyOperation('a\nb', 'number_lines')).toBe('1. a\n2. b');
    expect(applyOperation('a\nb', 'join_comma')).toBe('a, b');
    expect(runFlow(' b\na \na', ['trim', 'deduplicate', 'sort', 'uppercase'])).toEqual({
      ok: true,
      value: 'A\nB',
    });
    const detailed = runFlowDetailed('a\n\na', ['remove_empty', 'deduplicate']);
    expect(detailed.value).toBe('a');
    expect(detailed.trace[0]?.beforeLines).toBe(3);
    expect(detailed.trace[0]?.afterLines).toBe(2);
    expect(detailed.trace[1]?.afterLines).toBe(1);
  });

  it('converts JSON to CSV, CSV to JSON, and minifies JSON without throwing', () => {
    expect(convert('[{"nome":"Ana","f":"=1+1"},{"nome":"Bia","x":2}]', 'csv')).toEqual({
      ok: true,
      value: '"nome","f","x"\r\n"Ana","\'=1+1",""\r\n"Bia","","2"',
    });
    expect(convert('nome,valor\nAna,10', 'csv_to_json')).toEqual({
      ok: true,
      value: '[\n  {\n    "nome": "Ana",\n    "valor": 10\n  }\n]',
    });
    expect(convert('{\n  "a": 1\n}', 'json_minify')).toEqual({
      ok: true,
      value: '{"a":1}',
    });
    expect(convert('{', 'json')).toMatchObject({ ok: false });
    expect(convert('{"a":1}', 'csv')).toMatchObject({
      ok: false,
      error: expect.stringContaining('lista JSON'),
    });
    expect(convert('[1,2]', 'json')).toEqual({ ok: true, value: '[\n  1,\n  2\n]' });
  });

  it('counts words, lines and characters', () => {
    expect(textStats('')).toEqual({ characters: 0, words: 0, lines: 0 });
    expect(textStats('olá mundo\nnova linha')).toEqual({ characters: 20, words: 4, lines: 2 });
  });
});
