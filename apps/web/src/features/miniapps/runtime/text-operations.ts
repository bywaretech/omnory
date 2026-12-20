import { type Locale, useI18nStore } from '../../../i18n';
import { tr, translator } from '../../../app/tr';
import type { MiniAppDocument } from '@omnory/domain';
import { detectDelimited, parseDelimited } from '@omnory/transform';

export type TextOperation = MiniAppDocument['steps'][number];
type ConverterTarget = MiniAppDocument['target'];

export const TEXT_OPERATIONS: { id: TextOperation; label: string; hint: string }[] = [
  {
    id: 'trim',
    get label() {
      return tr('tools.trimWhitespace');
    },
    get hint() {
      return tr('tools.trimWhitespaceFromTheBeginningAndEndOfEach');
    },
  },
  {
    id: 'remove_empty',
    get label() {
      return tr('tools.removeEmptyLines');
    },
    get hint() {
      return tr('tools.removeBlankOrWhitespaceOnlyLines');
    },
  },
  {
    id: 'uppercase',
    get label() {
      return tr('tools.uppercase');
    },
    get hint() {
      return tr('tools.allTextInUppercase');
    },
  },
  {
    id: 'lowercase',
    get label() {
      return tr('tools.lowercase');
    },
    get hint() {
      return tr('tools.allTextInLowercase');
    },
  },
  {
    id: 'sort',
    get label() {
      return tr('tools.sortLines');
    },
    get hint() {
      return tr('tools.alphabeticalOrderRespectingAccents');
    },
  },
  {
    id: 'deduplicate',
    get label() {
      return tr('tools.removeDuplicates');
    },
    get hint() {
      return tr('tools.keepTheFirstOccurrenceOfEachLine');
    },
  },
  {
    id: 'reverse',
    get label() {
      return tr('tools.reverseOrder');
    },
    get hint() {
      return tr('tools.reverseTheOrderOfLines');
    },
  },
  {
    id: 'number_lines',
    get label() {
      return tr('tools.numberLines');
    },
    get hint() {
      return tr('tools.add123ToTheBeginningOfEach');
    },
  },
  {
    id: 'join_comma',
    get label() {
      return tr('tools.joinWithCommas');
    },
    get hint() {
      return tr('tools.joinAllLinesIntoACommaSeparatedList');
    },
  },
];

export const CONVERTER_TARGETS: {
  id: ConverterTarget;
  label: string;
  language: 'json' | 'plaintext';
  group: 'dados' | 'texto';
}[] = [
  {
    id: 'json',
    get label() {
      return tr('tools.formatJson');
    },
    language: 'json',
    group: 'dados',
  },
  {
    id: 'json_minify',
    get label() {
      return tr('tools.minifyJson');
    },
    language: 'json',
    group: 'dados',
  },
  { id: 'csv', label: 'JSON → CSV', language: 'plaintext', group: 'dados' },
  { id: 'csv_to_json', label: 'CSV → JSON', language: 'json', group: 'dados' },
  {
    id: 'uppercase',
    get label() {
      return tr('tools.uppercase2');
    },
    language: 'plaintext',
    group: 'texto',
  },
  {
    id: 'lowercase',
    get label() {
      return tr('tools.lowercase2');
    },
    language: 'plaintext',
    group: 'texto',
  },
  {
    id: 'trim',
    get label() {
      return tr('tools.trimWhitespace');
    },
    language: 'plaintext',
    group: 'texto',
  },
  {
    id: 'remove_empty',
    get label() {
      return tr('tools.noEmptyLines');
    },
    language: 'plaintext',
    group: 'texto',
  },
  {
    id: 'sort',
    get label() {
      return tr('tools.sortLines');
    },
    language: 'plaintext',
    group: 'texto',
  },
  {
    id: 'deduplicate',
    get label() {
      return tr('tools.removeDuplicateLines');
    },
    language: 'plaintext',
    group: 'texto',
  },
  {
    id: 'number_lines',
    get label() {
      return tr('tools.numberLines');
    },
    language: 'plaintext',
    group: 'texto',
  },
];

export const CONVERTER_EXAMPLES: Record<ConverterTarget, string> = {
  get json() {
    return tr('tools.jsonSample');
  },
  get json_minify() {
    return tr('tools.jsonMinifySample');
  },
  get csv() {
    return tr('tools.csvSample');
  },
  get csv_to_json() {
    return tr('tools.csvToJsonSample');
  },
  get uppercase() {
    return tr('tools.uppercaseSample');
  },
  get lowercase() {
    return tr('tools.lowercaseSample');
  },
  get trim() {
    return tr('tools.trimSample');
  },
  get remove_empty() {
    return tr('tools.removeEmptySample');
  },
  get sort() {
    return tr('tools.sortSample');
  },
  deduplicate: 'Ana\nBruno\nAna\nCarla\nBruno',
  get number_lines() {
    return tr('tools.numberLinesSample');
  },
};

interface AutomationPreset {
  id: string;
  label: string;
  description: string;
  steps: TextOperation[];
  sample: string;
}

export const AUTOMATION_PRESETS: AutomationPreset[] = [
  {
    id: 'clean-list',
    get label() {
      return tr('tools.cleanAndSortList');
    },
    get description() {
      return tr('tools.trimWhitespaceRemoveBlankLinesAndDuplicatesAndSort');
    },
    steps: ['trim', 'remove_empty', 'deduplicate', 'sort'],
    get sample() {
      return tr('tools.cleanListSample');
    },
  },
  {
    id: 'normalize-tags',
    get label() {
      return tr('tools.singleLineTags');
    },
    get description() {
      return tr('tools.normalizeToLowercaseRemoveDuplicatesAndJoinWithCommas');
    },
    steps: ['trim', 'remove_empty', 'lowercase', 'deduplicate', 'join_comma'],
    get sample() {
      return tr('tools.tagsSample');
    },
  },
  {
    id: 'numbered-checklist',
    get label() {
      return tr('tools.numberSteps');
    },
    get description() {
      return tr('tools.trimWhitespaceAndBlankLinesThenNumberEachItem');
    },
    steps: ['trim', 'remove_empty', 'number_lines'],
    get sample() {
      return tr('tools.numberedChecklistSample');
    },
  },
];

export const operationLabel = (op: string) => TEXT_OPERATIONS.find((o) => o.id === op)?.label ?? op;

export function applyOperation(
  text: string,
  operation: TextOperation,
  locale: Locale = useI18nStore.getState().locale,
): string {
  switch (operation) {
    case 'uppercase':
      return text.toUpperCase();
    case 'lowercase':
      return text.toLowerCase();
    case 'trim':
      return text
        .split('\n')
        .map((line) => line.trim())
        .join('\n');
    case 'remove_empty':
      return text
        .split('\n')
        .filter((line) => line.trim() !== '')
        .join('\n');
    case 'sort':
      return text
        .split('\n')
        .sort((a, b) => a.localeCompare(b, locale))
        .join('\n');
    case 'deduplicate':
      return [...new Set(text.split('\n'))].join('\n');
    case 'reverse':
      return text.split('\n').reverse().join('\n');
    case 'number_lines':
      return text
        ? text
            .split('\n')
            .map((line, i) => `${i + 1}. ${line}`)
            .join('\n')
        : '';
    case 'join_comma':
      return text
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .join(', ');
  }
}

type Outcome = { ok: true; value: string } | { ok: false; error: string };

export const runFlow = (source: string, steps: readonly TextOperation[]): Outcome => ({
  ok: true,
  value: steps.reduce((text, step) => applyOperation(text, step), source),
});

interface FlowStepTrace {
  step: TextOperation;
  beforeLines: number;
  afterLines: number;
  beforeChars: number;
  afterChars: number;
}

export function runFlowDetailed(
  source: string,
  steps: readonly TextOperation[],
  locale: Locale = useI18nStore.getState().locale,
) {
  let current = source;
  const trace: FlowStepTrace[] = [];
  for (const step of steps) {
    const before = textStats(current);
    current = applyOperation(current, step, locale);
    const after = textStats(current);
    trace.push({
      step,
      beforeLines: before.lines,
      afterLines: after.lines,
      beforeChars: before.characters,
      afterChars: after.characters,
    });
  }
  return { ok: true as const, value: current, trace };
}

const csvCell = (value: unknown) => {
  const text = String(value ?? '');
  return `"${(/^[=+@-]/.test(text) ? "'" : '') + text.replaceAll('"', '""')}"`;
};

export function convert(
  source: string,
  target: ConverterTarget,
  locale: Locale = useI18nStore.getState().locale,
): Outcome {
  const tr = translator(locale);
  try {
    if (target === 'json') return { ok: true, value: JSON.stringify(JSON.parse(source), null, 2) };
    if (target === 'json_minify') return { ok: true, value: JSON.stringify(JSON.parse(source)) };
    if (target === 'csv') {
      const rows: unknown = JSON.parse(source);
      if (
        !Array.isArray(rows) ||
        rows.some((r) => typeof r !== 'object' || r === null || Array.isArray(r))
      )
        return { ok: false, error: tr('tools.useAJsonListOfObjectsSuchAsName') };
      const keys = [...new Set(rows.flatMap((r) => Object.keys(r as object)))];
      return {
        ok: true,
        value: [
          keys.map(csvCell).join(','),
          ...rows.map((r) => keys.map((k) => csvCell((r as Record<string, unknown>)[k])).join(',')),
        ].join('\r\n'),
      };
    }
    if (target === 'csv_to_json') {
      if (!source.trim())
        return {
          ok: false,
          error: tr('tools.pasteCsvWithHeadersOnTheFirstLineSuch'),
        };
      const parsed = detectDelimited(source)?.rows ?? parseDelimited(source, ',');
      if (parsed.length < 2)
        return {
          ok: false,
          error: tr('tools.csvRequiresAHeaderRowAndAtLeastOne'),
        };
      const headers = parsed[0]!.map((h, i) => h.trim() || `coluna_${i + 1}`);
      const items = parsed.slice(1).map((row) =>
        Object.fromEntries(
          headers.map((header, i) => {
            const raw = row[i] ?? '';
            const num = raw.trim() !== '' ? Number(raw) : Number.NaN;
            return [header, Number.isFinite(num) ? num : raw];
          }),
        ),
      );
      return { ok: true, value: JSON.stringify(items, null, 2) };
    }
    return { ok: true, value: applyOperation(source, target, locale) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof SyntaxError ? tr('tools.invalidJson') : tr('tools.invalidInput'),
    };
  }
}

export function textStats(text: string) {
  const trimmed = text.trim();
  return {
    characters: text.length,
    words: trimmed ? trimmed.split(/\s+/u).length : 0,
    lines: text ? text.split('\n').length : 0,
  };
}
