import { describe, expect, it } from 'vitest';
import type { SearchDocument } from './search-index';
import { fingerprint, semanticText, VectorIndex } from './semantic';

const doc = (patch: Partial<SearchDocument>): SearchDocument => ({
  id: 'a',
  kind: 'text',
  language: null,
  title: '',
  body: '',
  name: '',
  url: '',
  ocr: '',
  createdAt: 0,
  updatedAt: 0,
  deleted: false,
  ...patch,
});

describe('semantic index', () => {
  it('builds bounded text from content fields and skips deleted or empty items', () => {
    expect(semanticText(doc({ title: 'Plano', body: 'Plano\n\n de  viagem', ocr: 'mapa' }))).toBe(
      'Plano de viagem mapa',
    );
    expect(semanticText(doc({ title: 'x', deleted: true }))).toBe('');
    expect(semanticText(doc({ title: 'ok' }))).toBe('');
    expect(semanticText(doc({ body: 'a'.repeat(5000) }))).toHaveLength(2000);
  });

  it('fingerprints change with content so unchanged items are not re-embedded', () => {
    expect(fingerprint('abc')).toBe(fingerprint('abc'));
    expect(fingerprint('abc')).not.toBe(fingerprint('abd'));
  });

  it('ranks by cosine similarity, honours threshold, exclusions and replacement', () => {
    const index = new VectorIndex();
    index.upsert('near', new Float32Array([1, 0.1, 0]), 'p1');
    index.upsert('far', new Float32Array([0, 0, 1]), 'p2');
    index.upsert('mid', new Float32Array([1, 1, 0]), 'p3');
    const query = new Float32Array([2, 0, 0]);
    expect(index.search(query, 5).map((h) => h.id)).toEqual(['near', 'mid']);
    expect(index.search(query, 5, { exclude: new Set(['near']) }).map((h) => h.id)).toEqual([
      'mid',
    ]);
    expect(index.has('near', 'p1')).toBe(true);
    index.upsert('near', new Float32Array([0, 0, 1]), 'p4');
    expect(index.has('near', 'p1')).toBe(false);
    expect(index.search(query, 5).map((h) => h.id)).toEqual(['mid']);
    expect(index.search(new Float32Array([1, 0]), 5)).toEqual([]);
    expect(() => index.upsert('bad', new Float32Array([1]), 'p')).toThrow();
    index.remove('mid');
    expect(index.size).toBe(2);
    index.clear();
    expect(index.search(query, 5)).toEqual([]);
  });

  it('never produces NaN scores for zero vectors', () => {
    const index = new VectorIndex();
    index.upsert('zero', new Float32Array([0, 0]), 'p');
    expect(index.search(new Float32Array([1, 0]), 3, { minScore: -1 })[0]?.score).toBe(0);
  });
});
