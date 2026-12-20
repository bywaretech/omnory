import { useI18nStore } from '../../../../i18n';
import { tr } from '../../../../app/tr';
import {
  ArrowDownToLine,
  Check,
  Copy,
  CornerUpLeft,
  Download,
  Eraser,
  Sparkles,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  CONVERTER_EXAMPLES,
  CONVERTER_TARGETS,
  convert,
  textStats,
} from '../../runtime/text-operations';
import { AppPane } from '../../shell/app-pane';
import type { AppProps } from '../../shell/app-props';
import { AppStatusBar } from '../../shell/app-status-bar';
import { AppToolbar, ToolbarButton, ToolbarGroup } from '../../shell/app-toolbar';
import { useCreateResult } from '../shared/create-result';

export function ConverterApp({ meta, doc, save, disabled, exportDocument }: AppProps) {
  const locale = useI18nStore((state) => state.locale);
  const outcome = useMemo(
    () => convert(doc.source, doc.target, locale),
    [doc.source, doc.target, locale],
  );
  const createResult = useCreateResult(meta.title);
  const [copied, setCopied] = useState(false);
  const input = textStats(doc.source);
  const output = useMemo(() => (outcome.ok ? textStats(outcome.value) : null), [outcome]);
  const currentTarget = CONVERTER_TARGETS.find((t) => t.id === doc.target);
  const language = currentTarget?.language ?? 'plaintext';
  const lineDiff = output ? output.lines - input.lines : 0;

  return (
    <div className="ma-app ma-converter">
      <AppToolbar label={tr('tools.conversions')}>
        <ToolbarGroup>
          <div className="ma-segmented" role="radiogroup" aria-label={tr('tools.operation')}>
            {CONVERTER_TARGETS.map((target) => (
              <button
                key={target.id}
                type="button"
                role="radio"
                aria-checked={doc.target === target.id}
                disabled={disabled}
                onClick={() => save({ target: target.id })}
              >
                {target.label}
              </button>
            ))}
          </div>
        </ToolbarGroup>
        <ToolbarGroup end>
          <ToolbarButton
            icon={<Sparkles size={14} aria-hidden="true" />}
            label={tr('tools.example')}
            showLabel
            disabled={disabled}
            onClick={() => save({ source: CONVERTER_EXAMPLES[doc.target] })}
          />
          <ToolbarButton
            icon={<Download size={15} aria-hidden="true" />}
            label={tr('tools.export')}
            showLabel
            onClick={() => void exportDocument()}
          />
        </ToolbarGroup>
      </AppToolbar>
      <div className="ma-split">
        <AppPane
          title={tr('tools.input')}
          meta={`${tr('tools.lineCount', { count: input.lines })} · ${tr('tools.characterCount', { count: input.characters.toLocaleString(locale) })}`}
          actions={
            <ToolbarButton
              icon={<Eraser size={14} aria-hidden="true" />}
              label={tr('tools.clearInput')}
              disabled={disabled || !doc.source}
              onClick={() => save({ source: '' })}
            />
          }
        >
          <textarea
            className="ma-code-area"
            aria-label={tr('tools.input')}
            spellCheck={false}
            disabled={disabled}
            value={doc.source}
            placeholder={tr('tools.pasteExample', { format: currentTarget?.label ?? 'JSON' })}
            onChange={(e) => save({ source: e.target.value })}
          />
        </AppPane>
        <AppPane
          title={tr('tools.result')}
          tone={outcome.ok ? undefined : 'error'}
          meta={
            outcome.ok && output
              ? `${tr('tools.lineCount', { count: output.lines })} · ${tr('tools.characterCount', { count: output.characters.toLocaleString(locale) })}${
                  lineDiff !== 0 ? ` (${lineDiff > 0 ? `+${lineDiff}` : lineDiff})` : ''
                }`
              : tr('tools.couldNotConvert')
          }
          actions={
            <>
              <ToolbarButton
                icon={
                  copied ? (
                    <Check size={14} aria-hidden="true" />
                  ) : (
                    <Copy size={14} aria-hidden="true" />
                  )
                }
                label={copied ? tr('tools.copied') : tr('tools.copyResult')}
                disabled={!outcome.ok}
                onClick={() =>
                  outcome.ok &&
                  void navigator.clipboard?.writeText(outcome.value).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1400);
                  })
                }
              />
              <ToolbarButton
                icon={<CornerUpLeft size={14} aria-hidden="true" />}
                label={tr('tools.useResultAsInput')}
                disabled={disabled || !outcome.ok}
                onClick={() => outcome.ok && save({ source: outcome.value })}
              />
            </>
          }
        >
          {outcome.ok ? (
            <textarea
              className="ma-code-area"
              aria-label={tr('tools.resultPreview')}
              readOnly
              value={outcome.value}
            />
          ) : (
            <div className="ma-pane-error" role="alert">
              <p>{outcome.error}</p>
              <button
                type="button"
                className="ma-link"
                disabled={disabled}
                onClick={() => save({ source: CONVERTER_EXAMPLES[doc.target] })}
              >
                {tr('tools.loadAValidExampleFor')} {currentTarget?.label}
              </button>
            </div>
          )}
          <div className="ma-pane-footer">
            <button
              type="button"
              className="ma-cta"
              disabled={disabled || !outcome.ok || !outcome.value}
              onClick={() => outcome.ok && createResult(outcome.value, language)}
            >
              <ArrowDownToLine size={14} aria-hidden="true" /> {tr('tools.createResultOnBoard')}
            </button>
          </div>
        </AppPane>
      </div>
      <AppStatusBar
        start={
          <span>
            {tr('tools.mode')} {currentTarget?.label ?? doc.target}
          </span>
        }
        end={<span>{tr('tools.livePreviewOriginalRemainsIntact')}</span>}
      />
    </div>
  );
}
