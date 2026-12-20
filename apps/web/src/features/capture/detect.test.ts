// @vitest-environment jsdom
import { loadHtmlToDoc } from '@omnory/editors';
import { richToPlainText, type RichNode } from '@omnory/domain';
import { expect, it } from 'vitest';
import { contentFromText, htmlIsMeaningful, sanitizeHtml } from './detect';

it('captures a table without requiring other rich markup and strips active attributes', async () => {
  const html =
    '<table onclick="alert(1)"><tr><th>Nome</th></tr><tr><td colspan="999999999"><script>alert(1)</script>Ana<img src="https://example.com/tracker"></td></tr></table>';
  expect(htmlIsMeaningful(html)).toBe(true);
  const clean = sanitizeHtml(html);
  expect(clean).toContain('<table>');
  expect(clean).not.toContain('<script');
  expect(clean).not.toContain('onclick');
  expect(clean).not.toContain('colspan');
  expect(clean).not.toContain('https://example.com');
  const parse = await loadHtmlToDoc();
  expect(richToPlainText(parse(clean) as RichNode)).toBe('Nome\nAna');
});

it('recognizes XML and YAML while preserving every source character', () => {
  for (const [language, source] of [
    ['xml', '<?xml version="1.0"?>\n<r a="1"/>\n'],
    ['xml', '<r/>\n'],
    ['xml', '<!DOCTYPE r SYSTEM "https://example.com/x"><r/>\n'],
    ['yaml', '# anotação\na: 1\nb: [2,3]\n'],
  ]) {
    expect(contentFromText(source!)).toMatchObject({ kind: 'code', language, source });
  }
});
