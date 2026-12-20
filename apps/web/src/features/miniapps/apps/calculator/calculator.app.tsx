import { useI18nStore } from '../../../../i18n';
import { tr } from '../../../../app/tr';
import { evaluateFormula } from '@omnory/domain';
import {
  ArrowDownToLine,
  Check,
  Copy,
  Delete,
  Download,
  History,
  PencilLine,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { type ClipboardEvent, type KeyboardEvent, useMemo, useRef, useState } from 'react';
import {
  type CalcKey,
  displayExpression,
  displayNumber,
  evaluateExpression,
  keyFromEvent,
  press,
} from '../../runtime/calculator';
import { formatNumber } from '../../runtime/sheet';
import type { AppProps } from '../../shell/app-props';
import { AppStatusBar } from '../../shell/app-status-bar';
import { AppToolbar, ToolbarButton, ToolbarGroup } from '../../shell/app-toolbar';
import { useCreateResult } from '../shared/create-result';
import { FieldInput, updateRow } from '../shared/field-input';
import { FieldsEditor } from '../shared/fields-editor';

export function evaluateCalculator(expression: string, values: Record<string, number>) {
  try {
    const value = Number(evaluateFormula(expression, values));
    return Number.isFinite(value)
      ? { ok: true as const, value }
      : { ok: false as const, error: tr('tools.theResultIsNotAFiniteNumber') };
  } catch (e) {
    return {
      ok: false as const,
      error: e instanceof Error ? e.message : tr('tools.invalidFormula'),
    };
  }
}

export function CalculatorApp(props: AppProps) {
  useI18nStore((state) => state.locale);
  return props.doc.fields.length ? (
    <FormulaCalculator {...props} />
  ) : (
    <KeypadCalculator {...props} />
  );
}

const HISTORY_LIMIT = 50;

const KEYS: {
  key: CalcKey;
  label: string;
  name: string;
  tone: 'digit' | 'op' | 'fn' | 'equals';
}[] = [
  {
    key: 'clear',
    label: 'AC',
    get name() {
      return tr('tools.clear');
    },
    tone: 'fn',
  },
  {
    key: 'sign',
    label: '±',
    get name() {
      return tr('tools.invertSign');
    },
    tone: 'fn',
  },
  {
    key: '%',
    label: '%',
    get name() {
      return tr('tools.percentage');
    },
    tone: 'fn',
  },
  {
    key: '/',
    label: '÷',
    get name() {
      return tr('tools.divide');
    },
    tone: 'op',
  },
  { key: '7', label: '7', name: '7', tone: 'digit' },
  { key: '8', label: '8', name: '8', tone: 'digit' },
  { key: '9', label: '9', name: '9', tone: 'digit' },
  {
    key: '*',
    label: '×',
    get name() {
      return tr('tools.multiply');
    },
    tone: 'op',
  },
  { key: '4', label: '4', name: '4', tone: 'digit' },
  { key: '5', label: '5', name: '5', tone: 'digit' },
  { key: '6', label: '6', name: '6', tone: 'digit' },
  {
    key: '-',
    label: '−',
    get name() {
      return tr('tools.subtract');
    },
    tone: 'op',
  },
  { key: '1', label: '1', name: '1', tone: 'digit' },
  { key: '2', label: '2', name: '2', tone: 'digit' },
  { key: '3', label: '3', name: '3', tone: 'digit' },
  {
    key: '+',
    label: '+',
    get name() {
      return tr('tools.add');
    },
    tone: 'op',
  },
  {
    key: 'back',
    label: '⌫',
    get name() {
      return tr('tools.delete');
    },
    tone: 'digit',
  },
  { key: '0', label: '0', name: '0', tone: 'digit' },
  {
    key: '.',
    get label() {
      return tr('tools.decimalMark');
    },
    get name() {
      return tr('tools.decimalSeparator');
    },
    tone: 'digit',
  },
  {
    key: '=',
    label: '=',
    get name() {
      return tr('tools.equals');
    },
    tone: 'equals',
  },
];

type HistoryEntry = { expression: string; result: string };

function KeypadCalculator({ meta, doc, save, disabled, exportDocument }: AppProps) {
  const locale = useI18nStore((state) => state.locale);
  const [evaluated, setEvaluated] = useState(false);
  const [pressed, setPressed] = useState<CalcKey | null>(null);
  const [copied, setCopied] = useState(false);
  const flash = useRef<ReturnType<typeof setTimeout>>(undefined);
  const createResult = useCreateResult(meta.title);
  const expression = doc.expression;
  const history = doc.rows.filter(
    (r): r is HistoryEntry =>
      typeof r['expression'] === 'string' && typeof r['result'] === 'string',
  );
  const preview = useMemo(() => evaluateExpression(expression, locale), [expression, locale]);
  const hasOperator = /\d[+\-*/]/.test(expression);
  const main =
    evaluated && preview?.ok ? displayNumber(preview.value) : displayExpression(expression) || '0';
  const size = main.length > 18 ? 'xs' : main.length > 12 ? 'sm' : 'lg';

  const apply = (key: CalcKey) => {
    if (disabled) return;
    setPressed(key);
    clearTimeout(flash.current);
    flash.current = setTimeout(() => setPressed(null), 140);
    const next = press({ expression, evaluated }, key);
    if (key === '=' && next.evaluated && next.expression !== expression) {
      save({
        expression: next.expression,
        rows: [{ expression, result: next.expression }, ...history].slice(0, HISTORY_LIMIT),
      });
    } else if (next.expression !== expression) save({ expression: next.expression });
    setEvaluated(next.evaluated);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const key = keyFromEvent(event);
    if (!key) return;
    event.preventDefault();
    apply(key);
  };

  const onPaste = (event: ClipboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const pasted = event.clipboardData.getData('text').trim();
    const cleaned = pasted
      .replace(/\s+/g, '')
      .replace(/×/g, '*')
      .replace(/÷/g, '/')
      .replace(/−/g, '-')
      .replace(/,/g, '.')
      .replace(/[^0-9+\-*/.]/g, '');
    if (!cleaned) return;
    event.preventDefault();
    const next = (evaluated ? cleaned : `${expression}${cleaned}`).slice(0, 120);
    save({ expression: next });
    setEvaluated(false);
  };

  return (
    <div className="ma-app ma-calc">
      <div className="ma-calc-stage">
        <div
          className="ma-calc-device"
          tabIndex={-1}
          role="application"
          aria-label={tr('tools.calculatorUseYourKeyboardNumbersEnterForEqualsBackspace')}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
        >
          <div className="ma-calc-display">
            <span className="ma-calc-trail" aria-hidden={!evaluated}>
              {evaluated && history[0] ? `${displayExpression(history[0].expression)} =` : ' '}
            </span>
            <output className="miniapp-result ma-calc-main" data-size={size} aria-live="polite">
              {main}
            </output>
            <span className="ma-calc-preview" data-error={(preview && !preview.ok) || undefined}>
              {!evaluated && hasOperator && preview
                ? preview.ok
                  ? `= ${displayNumber(preview.value)}`
                  : preview.error
                : ' '}
            </span>
            <div className="ma-calc-display-actions">
              <button
                type="button"
                className="ma-calc-copy"
                aria-label={copied ? tr('tools.resultCopied') : tr('tools.copyResult')}
                title={tr('tools.copyResult')}
                disabled={!preview?.ok}
                onClick={() =>
                  preview?.ok &&
                  void navigator.clipboard?.writeText(displayNumber(preview.value)).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1400);
                  })
                }
              >
                {copied ? (
                  <Check size={14} aria-hidden="true" />
                ) : (
                  <Copy size={14} aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                className="ma-calc-copy"
                aria-label={tr('tools.createResultOnBoard')}
                title={tr('tools.createResultOnBoard')}
                disabled={disabled || !preview?.ok}
                onClick={() => preview?.ok && createResult(String(preview.value), 'plaintext')}
              >
                <ArrowDownToLine size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="ma-calc-keys">
            {KEYS.map((k) => (
              <button
                key={k.key}
                type="button"
                className="ma-calc-key"
                data-tone={k.tone}
                data-pressed={pressed === k.key || undefined}
                aria-label={k.name}
                disabled={disabled}
                onClick={() => apply(k.key)}
              >
                {k.key === 'back' ? <Delete size={20} aria-hidden="true" /> : k.label}
              </button>
            ))}
          </div>
        </div>
        <aside className="ma-calc-history" aria-label={tr('tools.calculationHistory')}>
          <header>
            <span>
              <History size={14} aria-hidden="true" /> {tr('tools.history')}
            </span>
            <span className="ma-calc-history-actions">
              {history.length > 0 && (
                <button
                  type="button"
                  className="ma-text-button"
                  aria-label={tr('tools.clearHistory')}
                  disabled={disabled}
                  onClick={() => save({ rows: [] })}
                >
                  {tr('tools.clear')}
                </button>
              )}
              <ToolbarButton
                icon={<Download size={14} aria-hidden="true" />}
                label={tr('tools.export')}
                onClick={() => void exportDocument()}
              />
            </span>
          </header>
          {history.length === 0 ? (
            <p className="ma-calc-history-empty">
              {tr('tools.calculationsCompletedWithAppearHereSelectOneToContinue')}
            </p>
          ) : (
            <ol>
              {history.map((entry, i) => (
                <li key={`${i}-${entry.expression}`}>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={`Usar ${displayNumber(Number(entry.result))}`}
                    onClick={() => {
                      save({ expression: entry.result });
                      setEvaluated(true);
                    }}
                  >
                    <span>{displayExpression(entry.expression)}</span>
                    <strong>= {displayNumber(Number(entry.result))}</strong>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </aside>
      </div>
      <AppStatusBar
        start={<span>{tr('tools.keyboardEnabledPasteNumbersWithCtrlCmdV')}</span>}
        end={<span>{tr('tools.enterBackspaceCClear')}</span>}
      />
    </div>
  );
}

function FormulaCalculator({ meta, doc, save, disabled, exportDocument }: AppProps) {
  const [editing, setEditing] = useState(false);
  const [editingFields, setEditingFields] = useState(false);
  const [copied, setCopied] = useState(false);
  const formulaRef = useRef<HTMLInputElement>(null);
  const createResult = useCreateResult(meta.title);
  const row = doc.rows[0] ?? {};
  const numeric = doc.fields.filter((f) => f.type === 'number');
  const values = Object.fromEntries(numeric.map((f) => [f.key, Number(row[f.key] ?? 0) || 0]));
  const result = evaluateCalculator(doc.expression, values);

  const insertToken = (token: string) => {
    const input = formulaRef.current;
    if (!input) {
      save({ expression: `${doc.expression}${doc.expression.trim() ? ' * ' : ''}${token}` });
      return;
    }
    const start = input.selectionStart ?? doc.expression.length;
    const end = input.selectionEnd ?? doc.expression.length;
    const before = doc.expression.slice(0, start);
    const after = doc.expression.slice(end);
    const spacer = before.trim() && !/[+\-*/(%]\s*$/.test(before) ? ' * ' : '';
    const next = `${before}${spacer}${token}${after}`;
    save({ expression: next });
    requestAnimationFrame(() => {
      const caret = before.length + spacer.length + token.length;
      input.focus();
      input.setSelectionRange(caret, caret);
    });
  };

  return (
    <div className="ma-app ma-calc">
      <AppToolbar label={meta.title}>
        <ToolbarGroup>
          <ToolbarButton
            icon={
              editing ? (
                <X size={15} aria-hidden="true" />
              ) : (
                <PencilLine size={15} aria-hidden="true" />
              )
            }
            label={editing ? tr('tools.closeFormulaEditor') : tr('tools.editFormula')}
            showLabel
            pressed={editing}
            disabled={disabled}
            onClick={() => setEditing(!editing)}
          />
          <ToolbarButton
            icon={<SlidersHorizontal size={14} aria-hidden="true" />}
            label={tr('tools.fields2')}
            showLabel
            pressed={editingFields}
            disabled={disabled}
            onClick={() => setEditingFields(!editingFields)}
          />
        </ToolbarGroup>
        <ToolbarGroup end>
          <ToolbarButton
            icon={
              copied ? (
                <Check size={14} aria-hidden="true" />
              ) : (
                <Copy size={14} aria-hidden="true" />
              )
            }
            label={copied ? tr('tools.copied') : tr('tools.copyResult')}
            showLabel
            disabled={!result.ok}
            onClick={() =>
              result.ok &&
              void navigator.clipboard?.writeText(formatNumber(result.value)).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1400);
              })
            }
          />
          <ToolbarButton
            icon={<ArrowDownToLine size={14} aria-hidden="true" />}
            label={tr('tools.createOnBoard')}
            showLabel
            disabled={disabled || !result.ok}
            onClick={() => result.ok && createResult(String(result.value), 'plaintext')}
          />
          <ToolbarButton
            icon={<Download size={15} aria-hidden="true" />}
            label={tr('tools.export')}
            showLabel
            onClick={() => void exportDocument()}
          />
        </ToolbarGroup>
      </AppToolbar>
      <div className="ma-calc-stage ma-calc-stage-formula">
        {editingFields && (
          <section
            className="ma-inline-drawer ma-formula-drawer"
            aria-label={tr('tools.configureFields')}
          >
            <header>
              <strong>{tr('tools.calculatorFields')}</strong>
              <button
                type="button"
                className="ma-text-button"
                onClick={() => setEditingFields(false)}
              >
                {tr('tools.done')}
              </button>
            </header>
            <FieldsEditor
              fields={doc.fields}
              disabled={disabled}
              showKeys
              onChange={(fields) => save({ fields })}
            />
          </section>
        )}
        <section className="ma-formula-card" aria-label={meta.title}>
          <div className="ma-formula-inputs">
            {doc.fields.map((f) => (
              <label key={f.key} className="ma-number-field">
                <span>{f.label}</span>
                <FieldInput
                  field={f}
                  value={row[f.key]}
                  disabled={disabled}
                  onChange={(value) =>
                    save({ rows: updateRow(doc.rows.length ? doc.rows : [{}], 0, f.key, value) })
                  }
                />
              </label>
            ))}
          </div>
          <div className="ma-formula-result">
            <span>{tr('tools.result')}</span>
            <output
              className="miniapp-result"
              aria-live="polite"
              data-invalid={!result.ok || undefined}
            >
              {result.ok ? formatNumber(result.value) : '—'}
            </output>
            {!result.ok && !editing && (
              <p className="ma-hint">{tr('tools.fillInTheValuesToSeeTheResult')}</p>
            )}
          </div>
          {editing && (
            <div className="ma-formula-editor">
              <label className="ma-formula-field">
                <span>{tr('tools.formula')}</span>
                <input
                  ref={formulaRef}
                  className="ma-formula"
                  spellCheck={false}
                  disabled={disabled}
                  value={doc.expression}
                  aria-invalid={!result.ok || undefined}
                  onChange={(e) => save({ expression: e.target.value })}
                />
              </label>
              <p className={result.ok ? 'ma-hint' : 'ma-error'}>
                {result.ok ? tr('tools.useAndParenthesesWithTheNamesBelow') : result.error}
              </p>
              <div className="ma-chips">
                {numeric.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    className="ma-chip"
                    disabled={disabled}
                    onClick={() => insertToken(f.key)}
                  >
                    {f.label} <code>{f.key}</code>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
