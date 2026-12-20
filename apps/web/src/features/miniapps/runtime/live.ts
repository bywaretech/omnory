import { type Locale, useI18nStore } from '../../../i18n';
import { tr, translator } from '../../../app/tr';
import {
  contentTitle,
  contentToPlainText,
  evaluateFormula,
  miniAppDocumentSchema,
  type Block,
  type BlockId,
} from '@omnory/domain';
import { evaluateExpression, roundFloat } from './calculator';

type LiveReading =
  | { state: 'unbound' }
  | { state: 'missing' }
  | { state: 'invalid'; message: string; title: string }
  | { state: 'ok'; value: number; title: string; source: number; sourceDetail?: string };

interface LiveCandidate {
  id: BlockId;
  title: string;
  kindLabel: string;
  numericPreview: number | null;
}

export const LIVE_FORMULA_PRESETS: { label: string; expression: string }[] = [
  {
    get label() {
      return tr('tools.direct');
    },
    expression: 'valor',
  },
  { label: '+10%', expression: 'valor * 1.1' },
  {
    get label() {
      return tr('tools.annual12');
    },
    expression: 'valor * 12',
  },
  {
    get label() {
      return tr('tools.half');
    },
    expression: 'valor / 2',
  },
  {
    get label() {
      return tr('tools.double');
    },
    expression: 'valor * 2',
  },
];

function extractBlockSource(
  block: Block,
  locale: Locale = useI18nStore.getState().locale,
): {
  title: string;
  rawText: string | null;
  numeric: number | null;
  detail?: string;
} {
  const tr = translator(locale);
  if (block.content.kind === 'checklist') {
    const done = block.content.items.filter((i) => i.done).length;
    const total = block.content.items.length;
    return {
      title: contentTitle(block.content).slice(0, 80) || 'Checklist',
      rawText: String(done),
      numeric: done,
      detail: tr('tools.completedItems', { done, total }),
    };
  }
  if (block.content.kind === 'code' && block.content.miniApp) {
    const meta = block.content.miniApp;
    try {
      const doc = miniAppDocumentSchema.parse(JSON.parse(block.content.source));
      if (meta.id === 'calculator') {
        if (doc.fields.length) {
          const values = Object.fromEntries(
            doc.fields
              .filter((f) => f.type === 'number')
              .map((f) => [f.key, Number(doc.rows[0]?.[f.key] ?? 0) || 0]),
          );
          const v = Number(evaluateFormula(doc.expression, values));
          return {
            title: meta.title,
            rawText: Number.isFinite(v) ? String(v) : '',
            numeric: Number.isFinite(v) ? v : null,
            detail: tr('tools.calculatorResult'),
          };
        }
        const res = evaluateExpression(doc.expression);
        return {
          title: meta.title,
          rawText: res?.ok ? String(res.value) : '',
          numeric: res?.ok ? res.value : null,
          detail: tr('tools.calculatorResult'),
        };
      }
      if (meta.id === 'tracker') {
        const numField = doc.fields.find((f) => f.type === 'number');
        if (numField) {
          const total = doc.rows.reduce((sum, r) => sum + (Number(r[numField.key]) || 0), 0);
          return {
            title: meta.title,
            rawText: String(total),
            numeric: total,
            detail: tr('tools.fieldTotal', { field: numField.label }),
          };
        }
        return {
          title: meta.title,
          rawText: String(doc.rows.length),
          numeric: doc.rows.length,
          detail: tr('tools.recordTotal'),
        };
      }
    } catch {
      return { title: meta.title, rawText: '', numeric: null };
    }
  }
  const text = contentToPlainText(block.content);
  const trimmed = text.trim();
  const parsed = trimmed !== '' ? Number(trimmed) : Number.NaN;
  return {
    title: contentTitle(block.content).slice(0, 80) || block.content.kind,
    rawText: text,
    numeric: Number.isFinite(parsed) ? parsed : null,
  };
}

export function listLiveCandidates(
  blocks: ReadonlyMap<BlockId, Block>,
  selfId: BlockId,
  locale: Locale = useI18nStore.getState().locale,
): LiveCandidate[] {
  const tr = translator(locale);
  const result: LiveCandidate[] = [];
  for (const block of blocks.values()) {
    if (block.id === selfId || block.deletedAt !== null) continue;
    if (block.content.kind === 'code' && block.content.miniApp) {
      const appId = block.content.miniApp.id;
      if (appId !== 'tracker' && appId !== 'calculator') continue;
    }
    const info = extractBlockSource(block, locale);
    const kindLabel =
      block.content.kind === 'code' && block.content.miniApp
        ? block.content.miniApp.id === 'tracker'
          ? 'Tracker'
          : tr('tools.calculator')
        : block.content.kind === 'checklist'
          ? 'Checklist'
          : tr('tools.block');
    result.push({
      id: block.id,
      title: info.title,
      kindLabel,
      numericPreview: info.numeric,
    });
  }
  return result.sort(
    (a, b) => Number(b.numericPreview !== null) - Number(a.numericPreview !== null),
  );
}

export function readLiveValue(
  text: string | null,
  title: string,
  expression: string,
  sourceDetail?: string,
  locale: Locale = useI18nStore.getState().locale,
): LiveReading {
  const tr = translator(locale);
  if (text === null) return { state: 'missing' };
  const source = Number(text.trim());
  if (!text.trim() || !Number.isFinite(source))
    return { state: 'invalid', message: tr('tools.theSourceMustContainASingleNumber'), title };
  try {
    const value = Number(evaluateFormula(expression || 'valor', { valor: source }));
    if (!Number.isFinite(value))
      return { state: 'invalid', message: tr('tools.theResultIsNotAFiniteNumber'), title };
    return { state: 'ok', value: roundFloat(value), title, source, sourceDetail };
  } catch (e) {
    return {
      state: 'invalid',
      message: e instanceof Error ? e.message : tr('tools.invalidFormula'),
      title,
    };
  }
}

export function readLiveFromBlocks(
  blocks: ReadonlyMap<BlockId, Block>,
  sourceId: string | undefined,
  expression: string,
  locale: Locale = useI18nStore.getState().locale,
): LiveReading {
  if (!sourceId) return { state: 'unbound' };
  const block = blocks.get(sourceId as BlockId);
  if (!block || block.deletedAt !== null) return { state: 'missing' };
  const extracted = extractBlockSource(block, locale);
  return readLiveValue(extracted.rawText, extracted.title, expression, extracted.detail, locale);
}
