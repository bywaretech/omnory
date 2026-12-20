const COMBINING = /\p{M}/gu;

export function normalizeText(text: string): string {
  return text.normalize('NFKD').replace(COMBINING, '').toLowerCase();
}

export interface NormalizedMap {
  text: string;
  starts: Int32Array;
  ends: Int32Array;
}

export function normalizeWithMap(source: string): NormalizedMap {
  let out = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let index = 0;
  for (const char of source) {
    const normalized = char.normalize('NFKD').replace(COMBINING, '').toLowerCase();
    for (let i = 0; i < normalized.length; i++) {
      starts.push(index);
      ends.push(index + char.length);
    }
    out += normalized;
    index += char.length;
  }
  return { text: out, starts: Int32Array.from(starts), ends: Int32Array.from(ends) };
}

const WORD = /[\p{L}\p{N}_]+/gu;
const CAMEL_BOUNDARY = /(?<=[\p{Ll}\p{N}])(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})/u;

export function tokenize(text: string, options: { splitIdentifiers?: boolean } = {}): string[] {
  const stripped = text.normalize('NFKD').replace(COMBINING, '');
  const tokens: string[] = [];
  for (const match of stripped.matchAll(WORD)) {
    const word = match[0];
    const lower = word.toLowerCase();
    if (lower.length > 64) continue;
    tokens.push(lower);
    if (options.splitIdentifiers) {
      const parts = word.split(/_+/).flatMap((part) => part.split(CAMEL_BOUNDARY));
      if (parts.length > 1) {
        for (const part of parts) if (part.length > 1) tokens.push(part.toLowerCase());
      }
    }
  }
  return tokens;
}

export function hasSymbols(query: string): boolean {
  return /[^\p{L}\p{N}\s_"'-]/u.test(query);
}
