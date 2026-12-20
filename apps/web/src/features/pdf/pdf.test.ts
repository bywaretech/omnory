import { expect, it } from 'vitest';
import { PDF_LIMITS, pdfPagePlan } from './geometry';
import { pdfMatchingPages } from './find';
it('bounds rasterization and CSS dimensions for high DPI, extreme pages and zoom', () => {
  for (const [w, h] of [
    [612, 792],
    [792, 612],
    [100000, 1000],
    [1, 50000],
  ]) {
    const p = pdfPagePlan(w!, h!, 900, 200, 3);
    expect(w! * p.renderScale * h! * p.renderScale).toBeLessThanOrEqual(PDF_LIMITS.pixels + 1);
    expect(Math.max(w!, h!) * p.renderScale).toBeLessThanOrEqual(PDF_LIMITS.side);
    expect(Math.max(p.width, p.height)).toBeLessThanOrEqual(8192);
  }
  expect(pdfPagePlan(612, 792, 700, 'fit', 1).width).toBeCloseTo(668);
});
it('rejects invalid media boxes before canvas allocation', () => {
  for (const size of [0, -1, NaN, Infinity, 100001])
    expect(() => pdfPagePlan(size, 792, 900, 'fit', 1)).toThrow();
});
it('finds matching pages with phrases and normalized accents, including a single page', () => {
  const text = 'Introdução e ação\fDetalhes do projeto\fAção e projeto';
  expect(pdfMatchingPages(text, 'acao')).toEqual([1, 3]);
  expect(pdfMatchingPages(text, 'ação projeto')).toEqual([3]);
  expect(pdfMatchingPages(text, '"detalhes do projeto"')).toEqual([2]);
  expect(pdfMatchingPages('Página unica', 'unica')).toEqual([1]);
  expect(pdfMatchingPages(text, 'type:file')).toEqual([]);
  expect(pdfMatchingPages(null, 'query')).toEqual([]);
});
