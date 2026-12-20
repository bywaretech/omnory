import { describe, expect, it } from 'vitest';
import { normalizeWithMap, tokenize } from './normalize';
import { parseQuery } from './query';
import { type SearchDocument, SearchIndex } from './search-index';

const doc = (id: string, body: string, extra: Partial<SearchDocument> = {}): SearchDocument => ({
  id,
  kind: 'text',
  language: null,
  title: body.split('\n')[0] ?? '',
  body,
  name: '',
  url: '',
  ocr: '',
  createdAt: Date.now(),
  updatedAt: Date.now(),
  deleted: false,
  ...extra,
});

describe('normalization', () => {
  it('maps accent-folded text back to original offsets', () => {
    const map = normalizeWithMap('Ação ﬁnal');
    expect(map.text).toBe('acao final');
    const start = map.text.indexOf('final');
    expect('Ação ﬁnal'.slice(map.starts[start]!, map.ends[start + 4]!)).toBe('ﬁnal');
  });

  it('splits identifiers for code', () => {
    expect(tokenize('getUserName snake_case', { splitIdentifiers: true })).toEqual(
      expect.arrayContaining(['getusername', 'get', 'user', 'name', 'snake_case', 'snake', 'case']),
    );
  });

  it('parses filters in both languages', () => {
    const q = parseQuery('tipo:código lang:ts "frase exata" busca');
    expect(q.kinds).toEqual(['code']);
    expect(q.languages).toEqual(['ts']);
    expect(q.phrases).toEqual(['frase exata']);
    expect(q.terms).toEqual(['busca']);
  });
});

describe('search index', () => {
  const index = new SearchIndex();
  index.upsert(doc('1', 'Reunião sobre orçamento do próximo trimestre'));
  index.upsert(doc('2', 'Orçamento pessoal: mercado, aluguel'));
  index.upsert(
    doc('3', 'const value = items.map((x) => x * 2);', { kind: 'code', language: 'typescript' }),
  );
  index.upsert(doc('4', 'Lixo antigo sobre orçamento', { deleted: true }));
  index.upsert(
    doc('5', 'Captura de tela', { kind: 'image', ocr: 'Fatura número 4821 vencimento' }),
  );

  it('finds accented words with unaccented queries', () => {
    const result = index.search('orcamento');
    expect(result.hits.map((h) => h.id).sort()).toEqual(['1', '2']);
  });

  it('supports prefix search while typing', () => {
    expect(index.search('trimes').hits[0]?.id).toBe('1');
  });

  it('requires all terms', () => {
    expect(index.search('orçamento trimestre').hits.map((h) => h.id)).toEqual(['1']);
  });

  it('keeps symbols for literal code search', () => {
    const result = index.search('=> x * 2');
    expect(result.hits[0]?.id).toBe('3');
    expect(result.hits[0]?.match).toBe('literal');
  });

  it('filters by type and trash', () => {
    expect(index.search('type:code value').hits.map((h) => h.id)).toEqual(['3']);
    expect(index.search('in:trash orçamento').hits.map((h) => h.id)).toEqual(['4']);
  });

  it('reports OCR matches and highlights them', () => {
    const [hit] = index.search('fatura 4821').hits;
    expect(hit?.id).toBe('5');
    expect(hit?.field).toBe('ocr');
    const [start, end] = hit!.snippet.highlights[0]!;
    expect(hit!.snippet.text.slice(start, end).toLowerCase()).toBe('fatura');
  });

  it('removes documents cleanly', () => {
    const local = new SearchIndex();
    local.upsert(doc('a', 'efêmero'));
    local.remove('a');
    expect(local.search('efemero').total).toBe(0);
    expect(local.size).toBe(0);
  });

  it('answers 10k documents fast', () => {
    const big = new SearchIndex();
    const words = [
      'alpha',
      'beta',
      'gamma',
      'delta',
      'orçamento',
      'viagem',
      'código',
      'servidor',
      'reunião',
      'projeto',
    ];
    for (let i = 0; i < 10_000; i++) {
      const body =
        Array.from({ length: 30 }, (_, j) => words[(i * 7 + j * 3) % words.length]).join(' ') +
        ` item${i}`;
      big.upsert(doc(String(i), body));
    }
    const started = performance.now();
    for (let i = 0; i < 20; i++) big.search(`viag serv item${i * 13}`);
    const avg = (performance.now() - started) / 20;
    expect(avg).toBeLessThan(150);
  });
});
