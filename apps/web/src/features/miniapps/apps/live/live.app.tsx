import { useI18nStore } from '../../../../i18n';
import { tr } from '../../../../app/tr';
import { type BlockId } from '@omnory/domain';
import { Activity, ArrowRight, Check, Copy, Download, Link2, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useActions } from '../../../../app/ActionsContext';
import { useDoc, useServices } from '../../../../app/services';
import { useUi } from '../../../../state/ui';
import { LIVE_FORMULA_PRESETS, listLiveCandidates, readLiveFromBlocks } from '../../runtime/live';
import { formatNumber } from '../../runtime/sheet';
import { AppEmptyState } from '../../shell/app-empty-state';
import type { AppProps } from '../../shell/app-props';
import { AppStatusBar } from '../../shell/app-status-bar';
import { AppToolbar, ToolbarButton, ToolbarGroup } from '../../shell/app-toolbar';

export function LiveApp({ id, doc, save, disabled, exportDocument }: AppProps) {
  const locale = useI18nStore((state) => state.locale);
  const actions = useActions();
  const services = useServices();
  const [copied, setCopied] = useState(false);
  const sourceId = doc.bindings[0]?.blockId;
  const blocks = useDoc((s) => s.blocks);

  const candidates = useMemo(() => listLiveCandidates(blocks, id, locale), [blocks, id, locale]);
  const reading = useMemo(
    () => readLiveFromBlocks(blocks, sourceId, doc.expression, locale),
    [blocks, sourceId, doc.expression, locale],
  );

  const bind = (blockId: string) => save({ bindings: blockId ? [{ name: 'valor', blockId }] : [] });

  const createSampleSource = () => {
    const created = services.commands.create(
      {
        content: {
          kind: 'text',
          doc: {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: '100' }] }],
          },
        },
      },
      { anchor: { x: 0, y: 0 }, avoidCollisions: true },
    );
    bind(created);
  };

  return (
    <div className="ma-app ma-live">
      <AppToolbar label="Live Object">
        <ToolbarGroup>
          <div className="ma-select-tool">
            <span aria-hidden="true">{tr('tools.source')}</span>
            <select
              aria-label={tr('tools.sourceObject')}
              disabled={disabled}
              value={sourceId ?? ''}
              onChange={(e) => bind(e.target.value)}
            >
              <option value="">{tr('tools.chooseBlock')}</option>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>
        </ToolbarGroup>
        <ToolbarGroup end>
          {reading.state === 'ok' && (
            <ToolbarButton
              icon={
                copied ? (
                  <Check size={14} aria-hidden="true" />
                ) : (
                  <Copy size={14} aria-hidden="true" />
                )
              }
              label={copied ? tr('tools.copied') : tr('tools.copyValue')}
              showLabel
              onClick={() =>
                void navigator.clipboard?.writeText(formatNumber(reading.value)).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1400);
                })
              }
            />
          )}
          <ToolbarButton
            icon={<Download size={15} aria-hidden="true" />}
            label={tr('tools.export')}
            showLabel
            onClick={() => void exportDocument()}
          />
        </ToolbarGroup>
      </AppToolbar>
      <div className="ma-scroll ma-live-body">
        {reading.state === 'unbound' ? (
          <div className="ma-live-onboarding">
            <AppEmptyState
              icon={<Link2 size={22} />}
              title={tr('tools.connectALiveNumberFromYourBoard')}
              description={tr('tools.connectToANumberBlockATrackerTotalA')}
              action={
                candidates.length === 0 ? (
                  <button
                    type="button"
                    className="ma-cta"
                    disabled={disabled}
                    onClick={createSampleSource}
                  >
                    <Plus size={14} aria-hidden="true" /> {tr('tools.createExampleBlock100')}
                  </button>
                ) : undefined
              }
            />
            {candidates.length > 0 && (
              <section
                className="ma-live-picker"
                aria-label={tr('tools.availableSourcesOnTheBoard')}
              >
                <h3 className="ma-section-title">{tr('tools.availableOnThisBoard')}</h3>
                <div className="ma-live-candidates">
                  {candidates.slice(0, 6).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className="ma-live-candidate"
                      disabled={disabled}
                      onClick={() => bind(c.id)}
                    >
                      <div>
                        <strong>{c.title}</strong>
                        <span>{c.kindLabel}</span>
                      </div>
                      <span className="ma-live-candidate-val">
                        {c.numericPreview !== null ? formatNumber(c.numericPreview) : 'texto'}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        ) : (
          <article className="ma-live-card" data-state={reading.state}>
            <div className="ma-live-card-top">
              <span className="ma-live-eyebrow">
                <Activity size={14} aria-hidden="true" />{' '}
                {reading.state === 'missing' ? tr('tools.sourceRemoved') : reading.title}
              </span>
              {reading.state === 'ok' && (
                <span className="ma-live-flow-pill">
                  <span>{formatNumber(reading.source)}</span>
                  <ArrowRight size={11} aria-hidden="true" />
                  <code>{doc.expression || 'valor'}</code>
                </span>
              )}
            </div>
            <output
              className="miniapp-result"
              aria-live="polite"
              data-invalid={reading.state !== 'ok' || undefined}
            >
              {reading.state === 'ok' ? formatNumber(reading.value) : '—'}
            </output>
            <p className={reading.state === 'ok' ? 'ma-hint' : 'ma-error'}>
              {reading.state === 'ok'
                ? `Origem: ${formatNumber(reading.source)}${reading.sourceDetail ? ` (${reading.sourceDetail})` : ''} · atualiza automaticamente`
                : reading.state === 'missing'
                  ? tr('tools.theSourceBlockWasDeletedOrMovedToThe')
                  : reading.message}
            </p>
            {sourceId && reading.state !== 'missing' && (
              <button
                type="button"
                className="ma-link"
                onClick={() => {
                  useUi.getState().closeDialog();
                  actions.reveal(sourceId as BlockId);
                }}
              >
                {tr('tools.showSourceOnBoard')}
              </button>
            )}
          </article>
        )}
        {sourceId && (
          <div className="ma-live-formula-box">
            <label className="ma-formula-field">
              <span>{tr('tools.formulaVariableValor')}</span>
              <input
                className="ma-formula"
                spellCheck={false}
                value={doc.expression}
                disabled={disabled}
                onChange={(e) => save({ expression: e.target.value })}
              />
            </label>
            <div className="ma-chips" aria-label={tr('tools.quickFormulas')}>
              {LIVE_FORMULA_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  className="ma-chip"
                  data-active={(doc.expression || 'valor') === preset.expression || undefined}
                  disabled={disabled}
                  onClick={() => save({ expression: preset.expression })}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <AppStatusBar
        start={<span>{tr('tools.readOnlySourceNoCycles')}</span>}
        end={<span>{tr('tools.alsoUpdatesOnTheBoardCard')}</span>}
      />
    </div>
  );
}
