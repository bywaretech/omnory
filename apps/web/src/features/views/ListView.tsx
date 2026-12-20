import { type Block, type BlockId, contentTitle, contentToPlainText } from '@omnory/domain';
import { IconButton } from '@omnory/ui';
import { Crosshair, Download, Expand, RotateCcw, Trash2, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useDoc, useServices, useVaultSettings } from '../../app/services';
import { formatRelative, useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { KindIcon } from '../blocks/KindIcon';
import { KindFilters } from './KindFilters';
import { FacetBar } from '../tags/FacetBar';
import { matchesFacets } from '../tags/facets';

const HEADER_H = 40;
const ROW_H = 68;

type Row =
  { type: 'header'; key: string; label: string } | { type: 'item'; key: string; block: Block };

function dayKey(at: number) {
  const d = new Date(at);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function useCollectionIds(collectionId: string | null): ReadonlySet<string> | null {
  const services = useServices();
  const { collections } = useVaultSettings();
  const blocks = useDoc((s) => s.blocks);
  const query = collections.find((c) => c.id === collectionId)?.query ?? null;
  const [ids, setIds] = useState<ReadonlySet<string> | null>(null);
  useEffect(() => {
    if (query === null) {
      setIds(null);
      return;
    }
    let alive = true;
    const timer = setTimeout(() => {
      void services.search.query(query, 5000).then((result) => {
        if (alive && result) setIds(new Set(result.hits.map((h) => h.id)));
      });
    }, 150);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [services, query, blocks]);
  return query === null ? null : (ids ?? new Set());
}

export function useFilteredBlocks(
  kind: string | null,
  trash: boolean,
  collection: string | null = null,
): Block[] {
  const blocks = useDoc((s) => s.blocks);
  const facets = useUi((s) => s.facets);
  const members = useCollectionIds(trash ? null : collection);
  return useMemo(
    () =>
      [...blocks.values()]
        .filter(
          (b) =>
            (trash ? b.deletedAt !== null : b.deletedAt === null) &&
            b.content.kind !== 'frame' &&
            (kind === null || b.content.kind === kind) &&
            (members === null || members.has(b.id)) &&
            (trash || matchesFacets(b, facets)),
        )
        .sort((a, b) =>
          trash ? (b.deletedAt ?? 0) - (a.deletedAt ?? 0) : b.updatedAt - a.updatedAt,
        ),
    [blocks, kind, trash, members, facets],
  );
}

export default function ListView() {
  const t = useT();
  const actions = useActions();
  const filter = useUi((s) => s.listFilter);
  const selection = useUi((s) => s.selection);
  const blocks = useFilteredBlocks(filter.kind, filter.trash, filter.collection);
  const scroller = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState({ top: 0, height: 800 });

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const pinned = filter.trash ? [] : blocks.filter((b) => b.pinned);
    if (pinned.length > 0) {
      out.push({ type: 'header', key: 'h-pinned', label: t('daily.pin.pinned') });
      for (const block of pinned) out.push({ type: 'item', key: block.id, block });
    }
    const today = dayKey(Date.now());
    const yesterday = dayKey(Date.now() - 86_400_000);
    let current = '';
    for (const block of blocks) {
      if (!filter.trash && block.pinned) continue;
      const at = filter.trash ? (block.deletedAt ?? block.updatedAt) : block.updatedAt;
      const key = dayKey(at);
      if (key !== current) {
        current = key;
        const label =
          key === today
            ? t('list.today')
            : key === yesterday
              ? t('list.yesterday')
              : new Intl.DateTimeFormat(t.locale, { dateStyle: 'full' }).format(at);
        out.push({ type: 'header', key: `h-${key}`, label });
      }
      out.push({ type: 'item', key: block.id, block });
    }
    return out;
  }, [blocks, filter.trash, t]);

  const offsets = useMemo(() => {
    const list: number[] = [];
    let y = 0;
    for (const row of rows) {
      list.push(y);
      y += row.type === 'header' ? HEADER_H : ROW_H;
    }
    return { list, total: y };
  }, [rows]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const update = () => setRange({ top: el.scrollTop, height: el.clientHeight });
    update();
    el.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, []);

  let start = 0;
  while (start < rows.length - 1 && offsets.list[start + 1]! < range.top - 400) start++;
  let end = start;
  while (end < rows.length && offsets.list[end]! < range.top + range.height + 400) end++;
  const items = rows.filter((r): r is Extract<Row, { type: 'item' }> => r.type === 'item');

  const focusRow = (id: BlockId) =>
    scroller.current?.querySelector<HTMLElement>(`[data-row-id="${id}"]`)?.focus();

  return (
    <div className="list-view">
      <header className="view-header">
        <div>
          <h1>{filter.trash ? t('trash.title') : t('list.title')}</h1>
          <span className="muted">{t('list.count', { count: blocks.length })}</span>
        </div>
        <KindFilters />
      </header>
      {!filter.trash && <FacetBar />}
      <div
        className="list-scroll"
        ref={scroller}
        role="list"
        aria-label={filter.trash ? t('trash.title') : t('list.title')}
      >
        {blocks.length === 0 && (
          <p className="view-empty">{filter.trash ? t('list.emptyTrash') : t('list.empty')}</p>
        )}
        <div style={{ height: offsets.total, position: 'relative' }}>
          {rows.slice(start, end).map((row, i) => {
            const top = offsets.list[start + i]!;
            if (row.type === 'header') {
              return (
                <div
                  key={row.key}
                  className="list-day"
                  style={{ transform: `translateY(${top}px)` }}
                  role="presentation"
                >
                  {row.label}
                </div>
              );
            }
            const block = row.block;
            const title = contentTitle(block.content) || t(`kinds.${block.content.kind}`);
            const body = contentToPlainText(block.content).replace(/\s+/g, ' ').trim();
            const snippet = body.startsWith(title) ? body.slice(title.length).trim() : body;
            const index = items.findIndex((it) => it.block.id === block.id);
            return (
              <div
                key={row.key}
                className="list-row"
                role="listitem"
                tabIndex={0}
                data-row-id={block.id}
                data-presence-item={block.id}
                aria-selected={selection.has(block.id)}
                style={{ transform: `translateY(${top}px)` }}
                onClick={() => useUi.getState().select([block.id])}
                onDoubleClick={() =>
                  !filter.trash && useUi.getState().openDialog({ type: 'focus', id: block.id })
                }
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'ArrowDown' && items[index + 1]) {
                    e.preventDefault();
                    focusRow(items[index + 1]!.block.id);
                  } else if (e.key === 'ArrowUp' && items[index - 1]) {
                    e.preventDefault();
                    focusRow(items[index - 1]!.block.id);
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    if (filter.trash) actions.restore([block.id]);
                    else useUi.getState().openDialog({ type: 'focus', id: block.id });
                  } else if ((e.key === 'Delete' || e.key === 'Backspace') && !filter.trash) {
                    e.preventDefault();
                    actions.trash([block.id]);
                  }
                }}
                onFocus={() => useUi.getState().select([block.id])}
              >
                <span className="list-icon">
                  <KindIcon kind={block.content.kind} size={16} />
                </span>
                <span className="list-main">
                  <span className="list-title">{title}</span>
                  <span className="list-snippet">{snippet || ' '}</span>
                </span>
                <time className="list-time" dateTime={new Date(block.updatedAt).toISOString()}>
                  {filter.trash
                    ? t('trash.deletedAt', {
                        when: formatRelative(t.locale, block.deletedAt ?? block.updatedAt),
                      })
                    : formatRelative(t.locale, block.updatedAt)}
                </time>
                <span
                  className="list-actions"
                  role="group"
                  aria-label={t('list.actions', { title })}
                >
                  {filter.trash ? (
                    <>
                      <IconButton
                        label={t('menu.restore')}
                        icon={<RotateCcw size={14} />}
                        size="sm"
                        onClick={(e) => (e.stopPropagation(), actions.restore([block.id]))}
                      />
                      <IconButton
                        label={t('menu.deleteForever')}
                        icon={<X size={14} />}
                        size="sm"
                        onClick={(e) => (e.stopPropagation(), void actions.purge([block.id]))}
                      />
                    </>
                  ) : (
                    <>
                      <IconButton
                        label={t('menu.reveal')}
                        icon={<Crosshair size={14} />}
                        size="sm"
                        onClick={(e) => (e.stopPropagation(), actions.reveal(block.id))}
                      />
                      <IconButton
                        label={t('menu.openFocused')}
                        icon={<Expand size={14} />}
                        size="sm"
                        onClick={(e) => (
                          e.stopPropagation(),
                          useUi.getState().openDialog({ type: 'focus', id: block.id })
                        )}
                      />
                      <IconButton
                        label={t('menu.export')}
                        icon={<Download size={14} />}
                        size="sm"
                        onClick={(e) => (
                          e.stopPropagation(),
                          useUi.getState().openDialog({ type: 'export', ids: [block.id] })
                        )}
                      />
                      <IconButton
                        label={t('menu.trash')}
                        icon={<Trash2 size={14} />}
                        size="sm"
                        disabled={block.locked}
                        onClick={(e) => (e.stopPropagation(), actions.trash([block.id]))}
                      />
                    </>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
