import { DomainError } from '@omnory/domain';
import { inspectStructure } from './structure';

export type CaseMode = 'upper' | 'lower' | 'title' | 'sentence';

export function cleanWhitespace(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[\t ]+$/gm, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function changeCase(text: string, mode: CaseMode, locale?: string): string {
  switch (mode) {
    case 'upper':
      return text.toLocaleUpperCase(locale);
    case 'lower':
      return text.toLocaleLowerCase(locale);
    case 'title':
      return text
        .toLocaleLowerCase(locale)
        .replace(
          /(^|[\s\-–—(["'])(\p{L})/gu,
          (_, sep: string, ch: string) => sep + ch.toLocaleUpperCase(locale),
        );
    case 'sentence':
      return text
        .toLocaleLowerCase(locale)
        .replace(
          /(^\s*|[.!?]\s+|\n\s*)(\p{L})/gu,
          (_, sep: string, ch: string) => sep + ch.toLocaleUpperCase(locale),
        );
  }
}

export function sortLines(
  text: string,
  options: { descending?: boolean; locale?: string } = {},
): string {
  const collator = new Intl.Collator(options.locale, { sensitivity: 'base', numeric: true });
  const lines = text.split('\n').sort(collator.compare);
  return (options.descending ? lines.reverse() : lines).join('\n');
}

export function dedupeLines(text: string): string {
  const seen = new Set<string>();
  return text
    .split('\n')
    .filter((line) => {
      const key = line.trim();
      if (key.length === 0) return true;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .join('\n');
}

export function joinTexts(parts: readonly string[], separator = '\n\n'): string {
  return parts.filter((part) => part.trim().length > 0).join(separator);
}

export function splitParagraphs(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function formatJson(source: string, indent = 2): string {
  try {
    return JSON.stringify(JSON.parse(source), null, indent);
  } catch (error) {
    throw new DomainError('transform.invalidInput', {
      reason: (error as Error).message.slice(0, 200),
    });
  }
}

export function minifyJson(source: string): string {
  try {
    return JSON.stringify(JSON.parse(source));
  } catch (error) {
    throw new DomainError('transform.invalidInput', {
      reason: (error as Error).message.slice(0, 200),
    });
  }
}

export interface ValidationResult {
  valid: boolean;
  message: string | null;
  line: number | null;
}

export function validateJson(source: string): ValidationResult {
  try {
    JSON.parse(source);
    return { valid: true, message: null, line: null };
  } catch (error) {
    const message = (error as Error).message;
    const position = /position (\d+)/.exec(message)?.[1];
    const line = position ? source.slice(0, Number(position)).split('\n').length : null;
    return { valid: false, message, line };
  }
}

export function validateXml(source: string): ValidationResult {
  const result = inspectStructure(source, 'xml');
  return {
    valid: result.ok,
    message: result.ok ? null : result.reason === 'entities' ? 'entities-disabled' : result.message,
    line: result.ok ? null : result.line,
  };
}

export interface DiffLine {
  type: 'same' | 'added' | 'removed';
  text: string;
}

export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split('\n');
  const b = after.split('\n');
  if (a.length * b.length > 4_000_000) {
    return [
      ...a.map((text) => ({ type: 'removed' as const, text })),
      ...b.map((text) => ({ type: 'added' as const, text })),
    ];
  }
  const dp: Uint32Array[] = Array.from(
    { length: a.length + 1 },
    () => new Uint32Array(b.length + 1),
  );
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ type: 'same', text: a[i]! });
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) out.push({ type: 'removed', text: a[i++]! });
    else out.push({ type: 'added', text: b[j++]! });
  }
  while (i < a.length) out.push({ type: 'removed', text: a[i++]! });
  while (j < b.length) out.push({ type: 'added', text: b[j++]! });
  return out;
}
