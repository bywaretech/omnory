import { expect, it } from 'vitest';
import { inspectStructure, STRUCTURE_LIMITS } from './structure';
it('keeps YAML scalars, anchors and aliases without expanding recursive references', () => {
  const source = '# comentário\nbase: &base\n  value: 3\n  self: *base\ncopy: *base\n';
  const result = inspectStructure(source, 'yaml');
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.root.children?.[0]?.children?.[1]).toMatchObject({ kind: 'alias', value: '*base' });
  expect(result.formatted).toContain('# comentário');
  expect(result.formatted).toContain('*base');
  expect(inspectStructure(result.formatted, 'yaml').ok).toBe(true);
});
it('rejects invalid YAML, duplicate keys, unknown tags, unresolved aliases and multiple documents', () => {
  for (const source of ['a: [1,', 'a: 1\na: 2', 'a: !run hello', 'a: *missing', 'a: 1\n---\nb: 2'])
    expect(inspectStructure(source, 'yaml').ok).toBe(false);
});
it('never creates prototype properties from YAML or JSON keys', () => {
  for (const format of ['yaml', 'json'] as const) {
    const source =
      format === 'yaml' ? '__proto__: {polluted: true}' : '{"__proto__":{"polluted":true}}';
    const result = inspectStructure(source, format);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.root.children?.[0]?.label).toBe('__proto__');
    expect(Object.prototype).not.toHaveProperty('polluted');
  }
});
it('preserves XML order, namespaces, attributes, CDATA and mixed content without executing markup', () => {
  const source =
    '<r xmlns:x="urn:test"><x:p a="&amp;">Olá <b>mundo</b> !<![CDATA[<script/>]]></x:p><empty/></r>';
  const result = inspectStructure(source, 'xml');
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.root.children?.[1]?.children?.[0]).toMatchObject({ label: '@a', value: '&' });
  expect(result.formatted).toContain('Olá <b>mundo</b> !<![CDATA[<script/>]]>');
  expect(inspectStructure(result.formatted, 'xml').ok).toBe(true);
});
it('rejects DTD, declared entities and malformed XML', () => {
  for (const source of [
    '<!DOCTYPE r SYSTEM "https://example.com/x"><r/>',
    '<!DOCTYPE r [<!ENTITY x "x">]><r>&x;</r>',
  ])
    expect(inspectStructure(source, 'xml')).toMatchObject({ ok: false, reason: 'entities' });
  for (const source of [
    '<r><x></r>',
    '<r>&unknown;</r>',
    '<r/><b/>',
    '<r a="1" a="2"/>',
    '<p:r/>',
    '<r>&nbsp;</r>',
  ])
    expect(inspectStructure(source, 'xml').ok).toBe(false);
});
it('bounds source, nodes and depth for every structure', () => {
  expect(inspectStructure(' '.repeat(STRUCTURE_LIMITS.characters + 1), 'yaml')).toMatchObject({
    reason: 'limit',
  });
  expect(inspectStructure('['.repeat(60) + '0' + ']'.repeat(60), 'json')).toMatchObject({
    reason: 'limit',
  });
  expect(inspectStructure('<r>'.repeat(60) + '</r>'.repeat(60), 'xml')).toMatchObject({
    reason: 'limit',
  });
  expect(inspectStructure('a: [' + '0,'.repeat(6000) + '0]', 'yaml')).toMatchObject({
    reason: 'limit',
  });
});

it('preserves explicit XML whitespace and accepts user elements named parsererror', () => {
  const source = '<r xml:space="preserve">  <a/>  <b/> </r>';
  const result = inspectStructure(source, 'xml');
  expect(result.ok).toBe(true);
  if (result.ok) expect(result.formatted).toBe(source);
  expect(inspectStructure('<parsererror>user content</parsererror>', 'xml').ok).toBe(true);
});
it('represents complex YAML keys and validates alias keys without expanding them', () => {
  const result = inspectStructure('? [a, b]\n: value\n', 'yaml');
  expect(result.ok).toBe(true);
  if (result.ok) expect(result.root.children?.[0]?.children?.[0]).toMatchObject({ kind: 'array' });
  expect(inspectStructure('*missing: value', 'yaml').ok).toBe(false);
});
