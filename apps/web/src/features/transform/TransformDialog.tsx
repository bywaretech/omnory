import { placementRect } from '@omnory/application';
import { type Block, type BlockContent, type BlockId, contentToPlainText } from '@omnory/domain';
import { Button, Callout, Dialog } from '@omnory/ui';
import { CheckCircle2, XCircle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useDoc, useServices } from '../../app/services';
import { tr } from '../../app/tr';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import ImageTransformDialog from '../images/ImageTransformDialog';
import { availableOperations, type OperationId, runOperation } from './operations';

function previewText(content: BlockContent): string {
  return contentToPlainText(content).slice(0, 8000);
}

export default function TransformDialog({ ids }: { ids: BlockId[] }) {
  const image = useDoc((s) => ids.length === 1 && s.blocks.get(ids[0]!)?.content.kind === 'image');
  return image ? <ImageTransformDialog id={ids[0]!} /> : <TextTransformDialog ids={ids} />;
}

function TextTransformDialog({ ids }: { ids: BlockId[] }) {
  const t = useT();
  const services = useServices();
  const block = services.store.getState().blocks.get(ids[0]!) as Block | undefined;
  const ops = useMemo(() => (block ? availableOperations(block) : []), [block]);
  const [op, setOp] = useState<OperationId | null>(ops[0] ?? null);
  const [mode, setMode] = useState<'new' | 'replace'>('new');
  const [previous, setPrevious] = useState<BlockContent | null>(null);
  const close = () => useUi.getState().closeDialog();

  useEffect(() => {
    if (!block) return;
    void services.repository
      .listRevisions(block.id)
      .then((list) => setPrevious(list[0]?.content ?? null));
  }, [services, block]);

  const outcome = useMemo(
    () => (block && op ? runOperation(op, block, t.locale, previous) : null),
    [block, op, t.locale, previous],
  );
  if (!block) return null;

  const apply = () => {
    if (!outcome || outcome.type !== 'content') return;
    if (mode === 'replace' && outcome.replaceable && outcome.contents.length === 1) {
      services.commands.updateContent(block.id, outcome.contents[0]!, `transform:${Date.now()}`);
      services.store.sealCoalescing();
    } else {
      const placement = services.store.getState().placements.get(block.id);
      const rect = placement ? placementRect(placement) : null;
      const anchor = rect ? { x: rect.x + rect.w + 48, y: rect.y } : undefined;
      const created = services.commands.createMany(
        outcome.contents.map((content) => ({ content })),
        { anchor: anchor ?? { x: 0, y: 0 }, avoidCollisions: true },
        'transform',
      );
      useUi.getState().select(created);
    }
    close();
    useUi.getState().toast({
      message: tr('transform.title'),
      tone: 'success',
      action: { label: tr('common.undo'), run: () => services.store.undo() },
    });
  };

  const isContent = outcome?.type === 'content';
  return (
    <Dialog
      open
      onClose={close}
      title={t('transform.title')}
      description={t('transform.description')}
      size="xl"
      footer={
        <>
          {isContent && outcome.replaceable && outcome.contents.length === 1 && (
            <div className="transform-mode" role="radiogroup">
              <label className="checkbox-row">
                <input type="radio" checked={mode === 'new'} onChange={() => setMode('new')} />
                {t('transform.asNew')}
              </label>
              <label className="checkbox-row">
                <input
                  type="radio"
                  checked={mode === 'replace'}
                  onChange={() => setMode('replace')}
                />
                {t('transform.replace')}
              </label>
            </div>
          )}
          <Button onClick={close}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={!isContent} onClick={apply}>
            {t('common.apply')}
          </Button>
        </>
      }
    >
      <div className="ui-dialog-body transform-body">
        {ops.length > 0 && (
          <label className="transform-operation-select ui-field">
            <span className="ui-label">{t('transform.operation')}</span>
            <select
              className="ui-select"
              value={op ?? ''}
              onChange={(e) => setOp(e.target.value as OperationId)}
            >
              {ops.map((id) => (
                <option key={id} value={id}>
                  {t(`transform.ops.${id}`)}
                </option>
              ))}
            </select>
          </label>
        )}
        <nav className="transform-ops" aria-label={t('transform.operation')}>
          {ops.map((id) => (
            <button key={id} type="button" aria-pressed={op === id} onClick={() => setOp(id)}>
              {t(`transform.ops.${id}`)}
            </button>
          ))}
        </nav>
        <div className="transform-preview">
          {outcome?.type === 'content' && (
            <>
              {outcome.lossy && (
                <Callout tone="warning">
                  {t(
                    outcome.warning === 'structure' ? 'structure.formatWarning' : 'transform.lossy',
                  )}
                </Callout>
              )}
              {outcome.contents.length > 1 && (
                <p className="ui-hint">
                  {t('transform.split', { count: outcome.contents.length })}
                </p>
              )}
              <div className="side-by-side">
                <section>
                  <h4>{t('transform.before')}</h4>
                  <pre>{previewText(block.content)}</pre>
                </section>
                <section>
                  <h4>{t('transform.after')}</h4>
                  <pre>{outcome.contents.map(previewText).join('\n\n— — —\n\n')}</pre>
                </section>
              </div>
            </>
          )}
          {outcome?.type === 'validation' && (
            <Callout
              tone={outcome.valid ? 'success' : 'danger'}
              icon={outcome.valid ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
            >
              {outcome.valid
                ? t('transform.valid')
                : outcome.message === 'entities-disabled'
                  ? t('transform.entities')
                  : `${outcome.line ? t('transform.invalidAt', { line: outcome.line }) : ''} ${outcome.message ?? ''}`}
            </Callout>
          )}
          {outcome?.type === 'diff' && (
            <pre className="diff-view">
              {outcome.lines.map((line, i) => (
                <span key={i} data-type={line.type}>
                  {line.type === 'added' ? '+ ' : line.type === 'removed' ? '− ' : '  '}
                  {line.text}
                  {'\n'}
                </span>
              ))}
            </pre>
          )}
          {outcome?.type === 'error' && (
            <Callout tone="danger">
              {outcome.reason === 'noPrevious'
                ? t('transform.noPrevious')
                : t('transform.invalid', { reason: outcome.reason })}
            </Callout>
          )}
        </div>
      </div>
    </Dialog>
  );
}
