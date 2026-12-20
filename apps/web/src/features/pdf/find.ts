import { normalizeText, parseQuery } from '@omnory/search';
export function pdfMatchingPages(text: string | null, query: string): number[] {
  if (!text) return [];
  const parsed = parseQuery(query);
  const needles = [...parsed.phrases, ...parsed.terms];
  if (!needles.length) return [];
  return text.split('\f').flatMap((page, i) => {
    const normalized = normalizeText(page);
    return needles.every((n) => normalized.includes(n)) ? [i + 1] : [];
  });
}
