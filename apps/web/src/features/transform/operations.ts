import { translate } from '../../i18n';
import {
  type Block,
  type BlockContent,
  contentToPlainText,
  docFromPlainText,
  DomainError,
  isDomainError,
  uuidv7,
} from '@omnory/domain';
import { detectLanguage } from '@omnory/editors';
import {
  changeCase,
  cleanWhitespace,
  dedupeLines,
  detectDelimited,
  diffLines,
  type DiffLine,
  formatJson,
  minifyJson,
  objectsToRows,
  rowsToObjects,
  sortLines,
  splitParagraphs,
  stringifyDelimited,
  validateJson,
  inspectStructure,
} from '@omnory/transform';

export type OperationId =
  | 'clean'
  | 'upper'
  | 'lower'
  | 'title'
  | 'sentence'
  | 'sort'
  | 'sortDesc'
  | 'dedupe'
  | 'split'
  | 'toCode'
  | 'toText'
  | 'formatJson'
  | 'minifyJson'
  | 'validateJson'
  | 'validateXml'
  | 'validateYaml'
  | 'formatYaml'
  | 'formatXml'
  | 'csvToTable'
  | 'jsonToTable'
  | 'tableToJson'
  | 'tableToCsv'
  | 'compare';

type Outcome =
  | {
      type: 'content';
      contents: BlockContent[];
      lossy: boolean;
      replaceable: boolean;
      warning?: 'structure';
    }
  | { type: 'validation'; valid: boolean; message: string | null; line: number | null }
  | { type: 'diff'; lines: DiffLine[] }
  | { type: 'error'; reason: string };

const asText = (text: string, base: Block): BlockContent =>
  base.content.kind === 'code'
    ? { ...base.content, source: text }
    : { kind: 'text', doc: docFromPlainText(text) };

export function availableOperations(block: Block): OperationId[] {
  const c = block.content;
  if (c.kind === 'code' && c.miniApp) return [];
  const text = contentToPlainText(c);
  const ops: OperationId[] = [];
  if (c.kind === 'text' || c.kind === 'code') {
    ops.push('clean', 'upper', 'lower', 'title', 'sentence', 'sort', 'sortDesc', 'dedupe');
    if (c.kind === 'text') ops.push('split', 'toCode');
    if (c.kind === 'code') ops.push('toText');
    const json = validateJson(text).valid && /^\s*[[{]/.test(text);
    if (json) ops.push('formatJson', 'minifyJson', 'jsonToTable');
    if (c.kind === 'code' && (c.language === 'json' || json)) ops.push('validateJson');
    if ((c.kind === 'code' && c.language === 'xml') || /^\s*</.test(text))
      ops.push('validateXml', 'formatXml');
    if (c.kind === 'code' && c.language === 'yaml') ops.push('validateYaml', 'formatYaml');
    if (detectDelimited(text)) ops.push('csvToTable');
    ops.push('compare');
  }
  if (c.kind === 'table') ops.push('tableToJson', 'tableToCsv');
  if (c.kind === 'checklist') ops.push('sort', 'dedupe', 'toText');
  return [...new Set(ops)];
}

export function runOperation(
  op: OperationId,
  block: Block,
  locale: string,
  previous: BlockContent | null,
): Outcome {
  const c = block.content;
  if (c.kind === 'code' && c.miniApp)
    return {
      type: 'error',
      reason: translate(locale.startsWith('pt') ? 'pt-BR' : 'en-US', 'tools.openMiniapp'),
    };
  const text = contentToPlainText(c);
  const lossy = c.kind === 'text' || c.kind === 'checklist';
  try {
    switch (op) {
      case 'clean':
        return {
          type: 'content',
          contents: [asText(cleanWhitespace(text), block)],
          lossy,
          replaceable: true,
        };
      case 'upper':
      case 'lower':
      case 'title':
      case 'sentence':
        return {
          type: 'content',
          contents: [asText(changeCase(text, op, locale), block)],
          lossy,
          replaceable: true,
        };
      case 'sort':
      case 'sortDesc':
        if (c.kind === 'checklist') {
          const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
          const items = [...c.items].sort((a, b) => collator.compare(a.text, b.text));
          return {
            type: 'content',
            contents: [{ ...c, items: op === 'sortDesc' ? items.reverse() : items }],
            lossy: false,
            replaceable: true,
          };
        }
        return {
          type: 'content',
          contents: [asText(sortLines(text, { locale, descending: op === 'sortDesc' }), block)],
          lossy,
          replaceable: true,
        };
      case 'dedupe':
        if (c.kind === 'checklist') {
          const seen = new Set<string>();
          return {
            type: 'content',
            contents: [
              {
                ...c,
                items: c.items.filter(
                  (i) => !seen.has(i.text.trim()) && Boolean(seen.add(i.text.trim())),
                ),
              },
            ],
            lossy: false,
            replaceable: true,
          };
        }
        return {
          type: 'content',
          contents: [asText(dedupeLines(text), block)],
          lossy,
          replaceable: true,
        };
      case 'split':
        return {
          type: 'content',
          contents: splitParagraphs(text).map((p) => ({ kind: 'text', doc: docFromPlainText(p) })),
          lossy,
          replaceable: false,
        };
      case 'toCode':
        return {
          type: 'content',
          contents: [
            {
              kind: 'code',
              language: detectLanguage(text) ?? 'plaintext',
              source: text,
              lineNumbers: false,
              filename: null,
            },
          ],
          lossy,
          replaceable: true,
        };
      case 'toText':
        return {
          type: 'content',
          contents: [{ kind: 'text', doc: docFromPlainText(text) }],
          lossy: false,
          replaceable: true,
        };
      case 'formatJson':
        return {
          type: 'content',
          contents: [
            {
              kind: 'code',
              language: 'json',
              source: formatJson(text),
              lineNumbers: false,
              filename: c.kind === 'code' ? c.filename : null,
            },
          ],
          lossy,
          replaceable: true,
        };
      case 'minifyJson':
        return {
          type: 'content',
          contents: [
            {
              kind: 'code',
              language: 'json',
              source: minifyJson(text),
              lineNumbers: false,
              filename: c.kind === 'code' ? c.filename : null,
            },
          ],
          lossy,
          replaceable: true,
        };
      case 'validateJson':
        return { type: 'validation', ...validateJson(text) };
      case 'validateXml':
      case 'validateYaml': {
        const result = inspectStructure(text, op === 'validateXml' ? 'xml' : 'yaml');
        return {
          type: 'validation',
          valid: result.ok,
          message: result.ok
            ? null
            : result.reason === 'entities'
              ? 'entities-disabled'
              : result.message,
          line: result.ok ? null : result.line,
        };
      }
      case 'formatXml':
      case 'formatYaml': {
        const language = op === 'formatXml' ? 'xml' : 'yaml';
        const result = inspectStructure(text, language);
        if (!result.ok)
          return {
            type: 'error',
            reason:
              result.reason === 'entities' ? 'DTDs and entities are disabled' : result.message,
          };
        return {
          type: 'content',
          contents: [
            {
              kind: 'code',
              language,
              source: result.formatted,
              lineNumbers: false,
              filename: c.kind === 'code' ? c.filename : null,
            },
          ],
          lossy: true,
          warning: 'structure',
          replaceable: false,
        };
      }
      case 'csvToTable': {
        const parsed = detectDelimited(text);
        if (!parsed) throw new DomainError('transform.invalidInput', { reason: 'csv' });
        return {
          type: 'content',
          contents: [{ kind: 'table', header: true, rows: parsed.rows }],
          lossy,
          replaceable: false,
        };
      }
      case 'jsonToTable': {
        const rows = objectsToRows(JSON.parse(text));
        if (!rows)
          throw new DomainError('transform.invalidInput', { reason: 'array of objects expected' });
        return {
          type: 'content',
          contents: [{ kind: 'table', header: true, rows }],
          lossy: false,
          replaceable: false,
        };
      }
      case 'tableToJson': {
        if (c.kind !== 'table') throw new DomainError('transform.invalidInput');
        const data = c.header ? rowsToObjects(c.rows) : c.rows;
        return {
          type: 'content',
          contents: [
            {
              kind: 'code',
              language: 'json',
              source: JSON.stringify(data, null, 2),
              lineNumbers: false,
              filename: null,
            },
          ],
          lossy: false,
          replaceable: false,
        };
      }
      case 'tableToCsv': {
        if (c.kind !== 'table') throw new DomainError('transform.invalidInput');
        return {
          type: 'content',
          contents: [
            {
              kind: 'code',
              language: 'plaintext',
              source: stringifyDelimited(c.rows, ',', { guardFormulas: false }),
              lineNumbers: false,
              filename: `${uuidv7().slice(0, 8)}.csv`,
            },
          ],
          lossy: false,
          replaceable: false,
        };
      }
      case 'compare':
        if (!previous) return { type: 'error', reason: 'noPrevious' };
        return { type: 'diff', lines: diffLines(contentToPlainText(previous), text) };
    }
  } catch (error) {
    const reason = isDomainError(error)
      ? String(error.details?.['reason'] ?? error.code)
      : (error as Error).message;
    return { type: 'error', reason: reason.slice(0, 200) };
  }
}
