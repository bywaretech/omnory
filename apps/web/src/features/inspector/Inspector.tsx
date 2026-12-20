import { type Block, type BlockId, COLOR_TAGS, newRevisionId, type Revision } from '@omnory/domain';
import { LANGUAGES } from '@omnory/editors';
import { Button, IconButton, Switch } from '@omnory/ui';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  Copy,
  Crop,
  Download,
  Expand,
  Highlighter,
  History,
  RotateCcw,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useDoc, useServices } from '../../app/services';
import { tr } from '../../app/tr';
import { formatBytes, formatDateTime, formatRelative, useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { ReferencesSection } from '../references/ReferencesSection';
import { Dimensions } from './Dimensions';
import { KindIcon } from '../blocks/KindIcon';
import { downloadAsset } from '../blocks/MediaBlocks';
import { useOcrStatus } from '../ocr/useOcrStatus';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="inspector-row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Revisions({ block }: { block: Block }) {
  const t = useT();
  const services = useServices();
  const [revisions, setRevisions] = useState<Revision[] | null>(null);
  const updatedAt = block.updatedAt;
  useEffect(() => {
    let alive = true;
    void services.repository.listRevisions(block.id).then((list) => alive && setRevisions(list));
    return () => {
      alive = false;
    };
  }, [services, block.id, updatedAt]);
  if (!revisions) return null;
  if (revisions.length === 0) return <p className="inspector-hint">{t('inspector.noRevisions')}</p>;
  return (
    <ol className="revision-list">
      {revisions.slice(0, 12).map((revision) => (
        <li key={revision.id}>
          <History size={13} aria-hidden="true" />
          <time
            dateTime={new Date(revision.createdAt).toISOString()}
            title={formatDateTime(t.locale, revision.createdAt)}
          >
            {formatRelative(t.locale, revision.createdAt)}
          </time>
          <IconButton
            label={t('inspector.restoreRevision')}
            icon={<RotateCcw size={13} />}
            size="sm"
            onClick={async () => {
              await services.repository.putRevision(
                { ...revision, id: newRevisionId(), content: block.content, createdAt: Date.now() },
                50,
              );
              services.commands.updateContent(block.id, revision.content, `restore:${revision.id}`);
              services.store.sealCoalescing();
              useUi.getState().toast({
                message: tr('inspector.revisionRestored'),
                tone: 'success',
                action: { label: tr('common.undo'), run: () => services.store.undo() },
              });
            }}
          />
        </li>
      ))}
    </ol>
  );
}

function OcrSection({ block }: { block: Block }) {
  const t = useT();
  const services = useServices();
  const actions = useActions();
  const status = useOcrStatus();
  if (block.content.kind !== 'image') return null;
  const text = block.content.ocr;
  const busy = status.current === block.id;
  return (
    <section className="inspector-section">
      <h3>{t('ocr.title')}</h3>
      {text === null ? (
        <p className="inspector-hint">
          {status.unavailable ? t('ocr.unavailable') : busy ? t('ocr.running') : t('ocr.pending')}
        </p>
      ) : text === '' ? (
        <p className="inspector-hint">{t('ocr.empty')}</p>
      ) : (
        <pre className="ocr-text" tabIndex={0}>
          {text}
        </pre>
      )}
      <div className="inspector-actions">
        {text ? (
          <>
            <Button
              size="sm"
              icon={<Copy size={13} aria-hidden="true" />}
              onClick={() => void navigator.clipboard?.writeText(text)}
            >
              {t('ocr.copy')}
            </Button>
            <Button size="sm" onClick={() => actions.newTextFromPlain(text)}>
              {t('ocr.toText')}
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            disabled={busy || !services.ocr}
            onClick={() => services.ocr?.recognizeNow(block.id)}
          >
            {t('ocr.run')}
          </Button>
        )}
      </div>
    </section>
  );
}

function SingleInspector({ block }: { block: Block }) {
  const t = useT();
  const services = useServices();
  const actions = useActions();
  const placement = useDoc((s) => s.placements.get(block.id));
  const altId = useId();
  const content = block.content;
  const update = (next: Block['content'], key?: string) =>
    services.commands.updateContent(block.id, next, key ?? `inspector:${block.id}`);

  return (
    <>
      <section className="inspector-section">
        <div className="inspector-kind">
          <KindIcon kind={content.kind} size={16} />
          <span>{t(`kinds.${content.kind}`)}</span>
        </div>
        <div className="inspector-actions">
          <Button
            size="sm"
            icon={<Expand size={13} aria-hidden="true" />}
            onClick={() => useUi.getState().openDialog({ type: 'focus', id: block.id })}
          >
            {t('menu.openFocused')}
          </Button>
          <Button
            size="sm"
            icon={<Download size={13} aria-hidden="true" />}
            onClick={() => useUi.getState().openDialog({ type: 'export', ids: [block.id] })}
          >
            {t('common.export')}
          </Button>
          <Button
            size="sm"
            icon={<Wand2 size={13} aria-hidden="true" />}
            onClick={() => useUi.getState().openDialog({ type: 'transform', ids: [block.id] })}
          >
            {t('menu.transform')}
          </Button>
        </div>
      </section>

      {placement && !placement.collapsed && (
        <Dimensions
          key={`${placement.w}:${placement.minH ?? placement.h}`}
          placement={placement}
          id={block.id}
          locked={block.locked}
        />
      )}

      {content.kind === 'code' && (
        <section className="inspector-section">
          <label className="ui-field">
            <span className="ui-label">{t('inspector.language')}</span>
            <select
              className="ui-select"
              value={content.language}
              onChange={(e) => update({ ...content, language: e.target.value })}
            >
              {LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
          <label className="ui-field">
            <span className="ui-label">{t('inspector.filename')}</span>
            <input
              className="ui-input"
              value={content.filename ?? ''}
              placeholder="index.ts"
              onChange={(e) =>
                update({
                  ...content,
                  filename: e.target.value.trim() ? e.target.value.slice(0, 255) : null,
                })
              }
            />
          </label>
          <div className="inspector-switch">
            <span>{t('inspector.lineNumbers')}</span>
            <Switch
              label={t('inspector.lineNumbers')}
              checked={content.lineNumbers}
              onChange={(v) => update({ ...content, lineNumbers: v })}
            />
          </div>
        </section>
      )}

      {content.kind === 'image' && (
        <section className="inspector-section">
          <label className="ui-field" htmlFor={altId}>
            <span className="ui-label">{t('inspector.altText')}</span>
            <textarea
              id={altId}
              className="ui-textarea"
              rows={3}
              value={content.alt}
              onChange={(e) => update({ ...content, alt: e.target.value.slice(0, 10_000) })}
            />
            <span className="ui-hint">{t('inspector.altHint')}</span>
          </label>
          <div className="inspector-actions">
            <Button
              size="sm"
              variant="primary"
              icon={<Highlighter size={13} aria-hidden="true" />}
              onClick={() => useUi.getState().openDialog({ type: 'focus', id: block.id })}
            >
              {t('cards.annotate')}
              {content.annotations?.length ? ` (${content.annotations.length})` : ''}
            </Button>
            <Button
              size="sm"
              icon={<Crop size={13} aria-hidden="true" />}
              disabled={block.locked}
              onClick={() => useUi.getState().openDialog({ type: 'crop', id: block.id })}
            >
              {t('crop.action')}
            </Button>
            <Button
              size="sm"
              icon={<Download size={13} aria-hidden="true" />}
              onClick={() =>
                void downloadAsset(services, content.assetId, content.name, content.mime)
              }
            >
              {t('block.download')}
            </Button>
          </div>
        </section>
      )}

      {content.kind === 'image' && <OcrSection block={block} />}

      <section className="inspector-section">
        <h3>{t('inspector.appearance')}</h3>
        <div className="swatches" role="radiogroup" aria-label={t('inspector.color')}>
          {[null, ...COLOR_TAGS].map((color) => (
            <button
              key={color ?? 'none'}
              type="button"
              role="radio"
              aria-checked={block.color === color}
              aria-label={color ? t(`colors.${color}`) : t('menu.noColor')}
              className="swatch-button"
              onClick={() => services.commands.setColor([block.id], color)}
            >
              <span className="swatch" data-color={color ?? 'none'} />
            </button>
          ))}
        </div>
        <div className="inspector-switch">
          <span>{t('inspector.locked')}</span>
          <Switch
            label={t('inspector.locked')}
            checked={block.locked}
            onChange={(v) => services.commands.setLocked([block.id], v)}
          />
        </div>
        <div className="inspector-switch">
          <span>{t('daily.pin.pin')}</span>
          <Switch
            label={t('daily.pin.pin')}
            checked={Boolean(block.pinned)}
            onChange={(v) => services.commands.setPinned([block.id], v)}
          />
        </div>
        <div className="inspector-switch">
          <span>
            {t('daily.due.label')}
            {block.dueAt != null && (
              <span className="muted"> · {formatDateTime(t.locale, block.dueAt)}</span>
            )}
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => useUi.getState().openDialog({ type: 'due', ids: [block.id] })}
          >
            {block.dueAt != null ? t('daily.due.set').replace('…', '') : t('daily.due.set')}
          </Button>
        </div>
      </section>

      <section className="inspector-section">
        <h3>{t('inspector.details')}</h3>
        <dl className="inspector-list">
          <Row label={t('inspector.created')}>{formatDateTime(t.locale, block.createdAt)}</Row>
          <Row label={t('inspector.updated')}>{formatRelative(t.locale, block.updatedAt)}</Row>
          {placement && (
            <Row label={t('inspector.dimensions')}>
              {Math.round(placement.w)} × {Math.round(placement.h)}
            </Row>
          )}
          {(content.kind === 'file' || content.kind === 'image') && (
            <>
              <Row label={t('inspector.mime')}>{content.mime}</Row>
              {content.kind === 'file' && (
                <Row label={t('inspector.size')}>{formatBytes(t.locale, content.size)}</Row>
              )}
              {content.kind === 'image' && (
                <Row label={t('inspector.size')}>
                  {content.width} × {content.height} px
                </Row>
              )}
              {content.kind === 'file' && (
                <Row label={t('inspector.hash')}>
                  <code title={content.sha256}>{content.sha256.slice(0, 16)}…</code>
                </Row>
              )}
            </>
          )}
          <Row label={t('inspector.id')}>
            <code title={block.id}>{block.id.slice(0, 13)}…</code>
            <IconButton
              label={t('inspector.copyId')}
              icon={<Copy size={12} />}
              size="sm"
              onClick={() => void navigator.clipboard?.writeText(block.id)}
            />
          </Row>
        </dl>
      </section>

      <ReferencesSection key={block.id} block={block} />

      {(content.kind === 'text' ||
        content.kind === 'code' ||
        content.kind === 'checklist' ||
        content.kind === 'table' ||
        content.kind === 'link') && (
        <section className="inspector-section">
          <h3>{t('inspector.revisions')}</h3>
          <Revisions block={block} />
        </section>
      )}

      <section className="inspector-section">
        <Button
          variant="danger-ghost"
          size="sm"
          icon={<Trash2 size={13} aria-hidden="true" />}
          disabled={block.locked}
          onClick={() => actions.trash([block.id])}
        >
          {t('menu.trash')}
        </Button>
      </section>
    </>
  );
}

function MultiInspector({ ids }: { ids: BlockId[] }) {
  const t = useT();
  const services = useServices();
  const actions = useActions();
  const align = (mode: Parameters<typeof services.commands.align>[1]) =>
    services.commands.align(ids, mode);
  return (
    <>
      <section className="inspector-section">
        <p className="inspector-count">{t('inspector.multiple', { count: ids.length })}</p>
        <div className="inspector-actions">
          <Button
            size="sm"
            icon={<Download size={13} aria-hidden="true" />}
            onClick={() => useUi.getState().openDialog({ type: 'export', ids })}
          >
            {t('common.export')}
          </Button>
          <Button
            size="sm"
            icon={<Wand2 size={13} aria-hidden="true" />}
            onClick={() => useUi.getState().openDialog({ type: 'transform', ids })}
          >
            {t('menu.transform')}
          </Button>
          <Button size="sm" onClick={actions.group}>
            {t('menu.group')} / {t('menu.ungroup')}
          </Button>
        </div>
      </section>
      <section className="inspector-section">
        <h3>{t('inspector.arrange')}</h3>
        <div className="align-grid">
          <IconButton
            label={t('menu.alignLeft')}
            icon={<AlignStartVertical size={15} />}
            onClick={() => align('left')}
          />
          <IconButton
            label={t('menu.alignCenter')}
            icon={<AlignCenterVertical size={15} />}
            onClick={() => align('hcenter')}
          />
          <IconButton
            label={t('menu.alignRight')}
            icon={<AlignEndVertical size={15} />}
            onClick={() => align('right')}
          />
          <IconButton
            label={t('menu.alignTop')}
            icon={<AlignStartHorizontal size={15} />}
            onClick={() => align('top')}
          />
          <IconButton
            label={t('menu.alignMiddle')}
            icon={<AlignCenterHorizontal size={15} />}
            onClick={() => align('vcenter')}
          />
          <IconButton
            label={t('menu.alignBottom')}
            icon={<AlignEndHorizontal size={15} />}
            onClick={() => align('bottom')}
          />
          <IconButton
            label={t('menu.distributeH')}
            icon={<AlignHorizontalSpaceAround size={15} />}
            disabled={ids.length < 3}
            onClick={() => align('distributeX')}
          />
          <IconButton
            label={t('menu.distributeV')}
            icon={<AlignVerticalSpaceAround size={15} />}
            disabled={ids.length < 3}
            onClick={() => align('distributeY')}
          />
        </div>
      </section>
      <section className="inspector-section">
        <h3>{t('inspector.appearance')}</h3>
        <div className="swatches" role="group" aria-label={t('inspector.color')}>
          {[null, ...COLOR_TAGS].map((color) => (
            <button
              key={color ?? 'none'}
              type="button"
              aria-label={color ? t(`colors.${color}`) : t('menu.noColor')}
              className="swatch-button"
              onClick={() => services.commands.setColor(ids, color)}
            >
              <span className="swatch" data-color={color ?? 'none'} />
            </button>
          ))}
        </div>
      </section>
      <section className="inspector-section">
        <Button
          variant="danger-ghost"
          size="sm"
          icon={<Trash2 size={13} aria-hidden="true" />}
          onClick={() => actions.trash(ids)}
        >
          {t('menu.trash')}
        </Button>
      </section>
    </>
  );
}

export function Inspector() {
  const t = useT();
  const selection = useUi((s) => s.selection);
  const ids = useDoc((s) =>
    [...selection].filter((id) => s.blocks.get(id)?.deletedAt === null).join(','),
  );
  const list = ids ? (ids.split(',') as BlockId[]) : [];
  const single = useDoc((s) => (list.length === 1 ? s.blocks.get(list[0]!) : undefined));
  return (
    <aside className="inspector" aria-label={t('inspector.title')} data-stop-canvas>
      <header className="inspector-header">
        <h2>{t('inspector.title')}</h2>
        <IconButton
          label={t('inspector.close')}
          icon={<X size={15} />}
          size="sm"
          onClick={() => useUi.getState().setInspector(false)}
        />
      </header>
      <div className="inspector-scroll">
        {list.length === 0 && <p className="inspector-hint">{t('inspector.empty')}</p>}
        {single && <SingleInspector key={single.id} block={single} />}
        {list.length > 1 && <MultiInspector ids={list} />}
      </div>
    </aside>
  );
}
