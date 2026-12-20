import { normalizeWithMap } from './normalize';

export interface Snippet {
  text: string;
  highlights: [number, number][];
}

const WINDOW = 180;

export function buildSnippet(
  source: string,
  needles: readonly string[],
  phrases: readonly string[] = [],
): Snippet {
  const flat = source.replace(/\s+/g, ' ').trim();
  if (flat.length === 0) return { text: '', highlights: [] };
  const map = normalizeWithMap(flat);
  const ranges: [number, number][] = [];
  const patterns = [...phrases, ...needles].filter((n) => n.length > 0);
  for (const pattern of patterns) {
    let from = 0;
    while (ranges.length < 64) {
      const at = map.text.indexOf(pattern, from);
      if (at < 0) break;
      const isWordStart = at === 0 || !/[\p{L}\p{N}_]/u.test(map.text[at - 1]!);
      if (isWordStart || phrases.includes(pattern) || pattern.length > 2) {
        ranges.push([map.starts[at]!, map.ends[at + pattern.length - 1]!]);
      }
      from = at + pattern.length;
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const range of ranges) {
    const last = merged.at(-1);
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([...range]);
  }
  const first = merged[0]?.[0] ?? 0;
  let start = Math.max(0, first - Math.floor(WINDOW / 3));
  if (start > 0) {
    const space = flat.lastIndexOf(' ', start);
    start = space > first - WINDOW / 2 ? space + 1 : start;
  }
  let end = Math.min(flat.length, start + WINDOW);
  if (end < flat.length) {
    const space = flat.indexOf(' ', end);
    end = space > 0 && space - end < 20 ? space : end;
  }
  const prefix = start > 0 ? '…' : '';
  const suffix = end < flat.length ? '…' : '';
  const highlights = merged
    .filter(([s, e]) => s >= start && e <= end)
    .map(([s, e]) => [s - start + prefix.length, e - start + prefix.length] as [number, number]);
  return { text: prefix + flat.slice(start, end) + suffix, highlights };
}
