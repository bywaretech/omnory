import { useI18nStore } from '../../../../i18n';
import { tr } from '../../../../app/tr';
import { contentTitle, contentToPlainText } from '@omnory/domain';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  Check,
  Copy,
  Download,
  Eraser,
  Sparkles,
  Workflow,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useDoc } from '../../../../app/services';
import {
  AUTOMATION_PRESETS,
  operationLabel,
  runFlowDetailed,
  TEXT_OPERATIONS,
  textStats,
  type TextOperation,
} from '../../runtime/text-operations';
import { AppPane } from '../../shell/app-pane';
import type { AppProps } from '../../shell/app-props';
import { AppStatusBar } from '../../shell/app-status-bar';
import { AppToolbar, ToolbarButton, ToolbarGroup } from '../../shell/app-toolbar';
import { useCreateResult } from '../shared/create-result';

const MAX_STEPS = 20;

export function AutomationApp({ id, meta, doc, save, disabled, exportDocument }: AppProps) {
  const locale = useI18nStore((state) => state.locale);
  const blocks = useDoc((s) => s.blocks);
  const [copied, setCopied] = useState(false);
  const outcome = useMemo(
    () => runFlowDetailed(doc.source, doc.steps, locale),
    [doc.source, doc.steps, locale],
  );
  const createResult = useCreateResult(meta.title);
  const inputStats = textStats(doc.source);
  const outputStats = textStats(outcome.value);

  const importableBlocks = useMemo(
    () =>
      [...blocks.values()]
        .filter(
          (b) =>
            b.id !== id &&
            b.deletedAt === null &&
            !(b.content.kind === 'code' && b.content.miniApp) &&
            contentToPlainText(b.content).trim() !== '',
        )
        .map((b) => ({
          id: b.id,
          title: contentTitle(b.content).slice(0, 60) || b.content.kind,
          text: contentToPlainText(b.content),
        })),
    [blocks, id],
  );

  const swap = (from: number, to: number) => {
    const steps = [...doc.steps];
    [steps[from], steps[to]] = [steps[to]!, steps[from]!];
    save({ steps });
  };

  return (
    <div className="ma-app ma-automation">
      <AppToolbar label={tr('tools.workflow')}>
        <ToolbarGroup>
          <div className="ma-select-tool">
            <span aria-hidden="true">{tr('tools.addStep')}</span>
            <select
              aria-label={tr('tools.addStep')}
              disabled={disabled || doc.steps.length >= MAX_STEPS}
              value=""
              onChange={(e) =>
                e.target.value && save({ steps: [...doc.steps, e.target.value as TextOperation] })
              }
            >
              <option value="">{tr('tools.choose')}</option>
              {TEXT_OPERATIONS.map((op) => (
                <option key={op.id} value={op.id}>
                  {op.label}
                </option>
              ))}
            </select>
          </div>
          {doc.steps.length > 0 && (
            <ToolbarButton
              icon={<Eraser size={14} aria-hidden="true" />}
              label={tr('tools.clearSteps')}
              showLabel
              disabled={disabled}
              onClick={() => save({ steps: [] })}
            />
          )}
        </ToolbarGroup>
        <ToolbarGroup end>
          <ToolbarButton
            icon={<Download size={15} aria-hidden="true" />}
            label={tr('tools.export')}
            showLabel
            onClick={() => void exportDocument()}
          />
        </ToolbarGroup>
      </AppToolbar>
      <div className="ma-flow">
        <AppPane
          title={tr('tools.input')}
          meta={tr('tools.lineCount', { count: inputStats.lines })}
          actions={
            importableBlocks.length > 0 ? (
              <select
                className="ma-mini-select"
                aria-label={tr('tools.importTextFromABoardBlock')}
                disabled={disabled}
                value=""
                onChange={(e) => {
                  const found = importableBlocks.find((b) => b.id === e.target.value);
                  if (found) save({ source: found.text });
                }}
              >
                <option value="">{tr('tools.pullFromBlock')}</option>
                {importableBlocks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                  </option>
                ))}
              </select>
            ) : undefined
          }
        >
          <textarea
            className="ma-code-area"
            aria-label={tr('tools.input')}
            spellCheck={false}
            disabled={disabled}
            value={doc.source}
            placeholder={tr('tools.pasteAListOrTextForTheWorkflowTo')}
            onChange={(e) => save({ source: e.target.value })}
          />
        </AppPane>
        <section className="ma-pipeline" aria-label={tr('tools.automationSteps')}>
          {doc.steps.length === 0 ? (
            <div className="ma-pipeline-empty">
              <Workflow size={20} aria-hidden="true" />
              <strong>{tr('tools.buildAWorkflowInSeconds')}</strong>
              <span>{tr('tools.chooseARecipeBelowOrAddStepsUsingThe')}</span>
              <div className="ma-preset-stack">
                {AUTOMATION_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="ma-preset-card"
                    disabled={disabled}
                    onClick={() =>
                      save({
                        steps: preset.steps,
                        source: doc.source.trim() ? doc.source : preset.sample,
                      })
                    }
                  >
                    <strong>
                      <Sparkles size={12} aria-hidden="true" /> {preset.label}
                    </strong>
                    <span>{preset.description}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <ol>
              {doc.steps.map((step, i) => {
                const trace = outcome.trace[i];
                const delta =
                  trace && doc.source
                    ? trace.afterLines !== trace.beforeLines
                      ? `${trace.beforeLines} → ${tr('tools.lineCount', { count: trace.afterLines })}`
                      : trace.afterChars !== trace.beforeChars
                        ? `${trace.beforeChars} → ${trace.afterChars} carac.`
                        : tr('tools.unchanged')
                    : null;
                return (
                  <li key={`${step}-${i}`} className="ma-step">
                    <span className="ma-step-index">{i + 1}</span>
                    <div className="ma-step-body">
                      <span className="ma-step-label">{operationLabel(step)}</span>
                      {delta && <span className="ma-step-delta">{delta}</span>}
                    </div>
                    <span className="ma-step-actions">
                      <ToolbarButton
                        icon={<ArrowUp size={13} aria-hidden="true" />}
                        label={`Subir etapa ${i + 1}`}
                        disabled={disabled || i === 0}
                        onClick={() => swap(i, i - 1)}
                      />
                      <ToolbarButton
                        icon={<ArrowDown size={13} aria-hidden="true" />}
                        label={`Descer etapa ${i + 1}`}
                        disabled={disabled || i === doc.steps.length - 1}
                        onClick={() => swap(i, i + 1)}
                      />
                      <ToolbarButton
                        icon={<X size={13} aria-hidden="true" />}
                        label={`Remover etapa ${i + 1}`}
                        disabled={disabled}
                        onClick={() => save({ steps: doc.steps.filter((_, n) => n !== i) })}
                      />
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
        <AppPane
          title={tr('tools.result')}
          meta={`${tr('tools.lineCount', { count: outputStats.lines })} · ${tr('tools.stepCount', { count: doc.steps.length })}`}
          actions={
            <ToolbarButton
              icon={
                copied ? (
                  <Check size={14} aria-hidden="true" />
                ) : (
                  <Copy size={14} aria-hidden="true" />
                )
              }
              label={copied ? tr('tools.copied') : tr('tools.copyResult')}
              disabled={!outcome.value}
              onClick={() =>
                outcome.value &&
                void navigator.clipboard?.writeText(outcome.value).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1400);
                })
              }
            />
          }
        >
          <textarea
            className="ma-code-area"
            aria-label={tr('tools.resultPreview')}
            readOnly
            value={outcome.value}
          />
          <div className="ma-pane-footer">
            <button
              type="button"
              className="ma-cta"
              disabled={disabled || !outcome.value}
              onClick={() => createResult(outcome.value, 'plaintext')}
            >
              <ArrowDownToLine size={14} aria-hidden="true" /> {tr('tools.createResultOnBoard')}
            </button>
          </div>
        </AppPane>
      </div>
      <AppStatusBar
        start={
          <span>
            {inputStats.lines} → {outputStats.lines} {tr('tools.lines')} {doc.steps.length}/
            {MAX_STEPS} {tr('tools.steps')}
          </span>
        }
        end={<span>{tr('tools.liveLocalProcessingOriginalPreserved')}</span>}
      />
    </div>
  );
}
