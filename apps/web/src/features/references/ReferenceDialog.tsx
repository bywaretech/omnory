import { contentTitle, MAX_BLOCK_REFERENCES, type BlockId } from '@omnory/domain';
import { normalizeText } from '@omnory/search';
import { Button, Callout, Dialog } from '@omnory/ui';
import { Search, Link2 } from 'lucide-react';
import { useDeferredValue, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useDoc, useServices } from '../../app/services';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { KindIcon } from '../blocks/KindIcon';
export default function ReferenceDialog({
  id,
  returnFocus = false,
}: {
  id: BlockId;
  returnFocus?: boolean;
}) {
  const t = useT(),
    services = useServices();
  const blocks = useDoc((s) => s.blocks),
    source = blocks.get(id);
  const [query, setQuery] = useState(''),
    [limit, setLimit] = useState(20),
    [error, setError] = useState(false);
  const deferred = useDeferredValue(query);
  const list = useRef<HTMLUListElement>(null),
    input = useRef<HTMLInputElement>(null);
  const kinds = t.m.kinds;
  const candidates = useMemo(
    () =>
      [...blocks.values()]
        .filter((b) => b.id !== id && b.deletedAt === null && !source?.references?.includes(b.id))
        .map((block) => {
          const title = contentTitle(block.content).slice(0, 160) || kinds[block.content.kind];
          return { block, title, search: normalizeText(`${title} ${block.id}`) };
        }),
    [blocks, id, source?.references, kinds],
  );
  const filtered = useMemo(() => {
    const needle = normalizeText(deferred);
    return candidates.filter((item) => !needle || item.search.includes(needle));
  }, [candidates, deferred]);
  const editable = source && !source.locked && source.deletedAt === null;
  const full = (source?.references?.length ?? 0) >= MAX_BLOCK_REFERENCES;

  const moveFocus = (event: KeyboardEvent, from: number) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const buttons = [...(list.current?.querySelectorAll('button') ?? [])];
    const next = from + (event.key === 'ArrowDown' ? 1 : -1);
    event.preventDefault();
    if (next < 0) input.current?.focus();
    else buttons[Math.min(next, buttons.length - 1)]?.focus();
  };
  const finish = () => {
    if (returnFocus) useUi.getState().openDialog({ type: 'focus', id });
    else useUi.getState().closeDialog();
  };
  const add = (target: BlockId) => {
    if (!services.commands.addReference(id, target)) {
      setError(true);
      return;
    }
    finish();
    useUi.getState().toast({
      message: t('references.added'),
      tone: 'success',
      action: { label: t('common.undo'), run: () => services.store.undo() },
    });
  };
  return (
    <Dialog
      open
      onClose={finish}
      size="md"
      title={t('references.choose')}
      description={t('references.description')}
      footer={<Button onClick={finish}>{t('common.cancel')}</Button>}
    >
      <div className="ui-dialog-body reference-picker">
        {!editable && <Callout tone="warning">{t('references.readonly')}</Callout>}
        {full && (
          <Callout tone="warning">{t('references.limit', { count: MAX_BLOCK_REFERENCES })}</Callout>
        )}
        {error && <Callout tone="danger">{t('references.failed')}</Callout>}
        <label className="reference-search">
          <Search size={15} aria-hidden="true" />
          <span className="sr-only">{t('references.search')}</span>
          <input
            ref={input}
            className="ui-input"
            autoFocus
            onKeyDown={(e) => moveFocus(e, -1)}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(20);
            }}
            placeholder={t('references.search')}
          />
        </label>
        <p role="status" className="ui-hint">
          {filtered.length
            ? t('references.results', { count: filtered.length })
            : t('references.empty')}
        </p>
        <ul ref={list} className="reference-candidates">
          {filtered.slice(0, limit).map(({ block, title }, index) => (
            <li key={block.id}>
              <button
                disabled={!editable || full}
                onClick={() => add(block.id)}
                onKeyDown={(e) => moveFocus(e, index)}
                aria-label={t('references.chooseTarget', { title })}
              >
                <KindIcon kind={block.content.kind} size={17} />
                <span>
                  <strong>{title}</strong>
                  <small>
                    {t(`kinds.${block.content.kind}`)} · {block.id.slice(0, 13)}…
                  </small>
                </span>
                <Link2 size={14} />
              </button>
            </li>
          ))}
        </ul>
        {filtered.length > limit && (
          <Button size="sm" onClick={() => setLimit((v) => v + 20)}>
            {t('references.more')}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
