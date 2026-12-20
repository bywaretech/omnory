import { contentTitle, type BlockId } from '@omnory/domain';
import { type SearchHit, type SearchResult } from '@omnory/search';
import { Dialog, Kbd } from '@omnory/ui';
import { Bookmark, Images, Search, ShieldCheck, Sparkles, Trash2, X } from 'lucide-react';
import { Fragment, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useDoc, useServices, useVaultSettings } from '../../app/services';
import { formatRelative, useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { BlockContent } from '../blocks/BlockContent';
import { KindIcon } from '../blocks/KindIcon';
import { pdfMatchingPages } from '../pdf/find';
import { useOcrStatus } from '../ocr/useOcrStatus';
import { useSemanticStatus } from '../semantic/SemanticSettings';
import { useVisualStatus } from '../visual/VisualSettings';
import { useAssetUrl } from '../blocks/useAssetUrl';

const FILTERS = ['text', 'code', 'image', 'file', 'link', 'checklist', 'table'] as const;

function Highlighted({ text, ranges }: { text: string; ranges: [number, number][] }) {
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  ranges.forEach(([start, end], i) => {
    if (start > cursor) parts.push(<Fragment key={`t${i}`}>{text.slice(cursor, start)}</Fragment>);
    parts.push(<mark key={`m${i}`}>{text.slice(start, end)}</mark>);
    cursor = end;
  });
  if (cursor < text.length) parts.push(<Fragment key="end">{text.slice(cursor)}</Fragment>);
  return <>{parts}</>;
}

function PageBadge({ id, query }: { id: BlockId; query: string }) {
  const t = useT();
  const content = useDoc((s) => {
    const c = s.blocks.get(id)?.content;
    return c?.kind === 'file' ? c : null;
  });
  const page = content?.text ? pdfMatchingPages(content.text, query)[0] : undefined;
  return page ? (
    <>
      <span className="badge">{t('search.page', { page })}</span>
      {content?.pdf?.ocrPages.includes(page) && (
        <span className="badge">{t('search.via.ocr')}</span>
      )}
    </>
  ) : null;
}

function Preview({ id }: { id: BlockId }) {
  const block = useDoc((s) => s.blocks.get(id));
  if (!block) return null;
  return (
    <div className="search-preview-card" data-kind={block.content.kind}>
      <BlockContent block={block} editing={false} surface="preview" />
    </div>
  );
}

export default function SearchDialog() {
  const t = useT();
  const services = useServices();
  const actions = useActions();
  const settings = useVaultSettings();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<string | null>(null);
  const [trash, setTrash] = useState(false);
  const [limit, setLimit] = useState(40);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const ocrStatus = useOcrStatus();
  const indexed = useSyncExternalStore(services.search.subscribe, () => services.search.indexed);
  const indexVersion = useSyncExternalStore(
    services.search.subscribe,
    () => services.search.version,
  );
  const semanticStatus = useSemanticStatus();
  const [related, setRelated] = useState<SearchHit[]>([]);
  const [photos, setPhotos] = useState<SearchHit[]>([]);
  const visualStatus = useVisualStatus();
  const close = () => useUi.getState().closeDialog();

  const fullQuery = useMemo(
    () => [kind ? `type:${kind}` : '', trash ? 'in:trash' : '', query].filter(Boolean).join(' '),
    [kind, trash, query],
  );

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(
      () => {
        void services.search.query(fullQuery, limit).then((next) => {
          if (alive && next) {
            setResult(next);
            setActive((a) => Math.min(a, Math.max(0, next.hits.length - 1)));
          }
        });
      },
      query.length === 0 ? 0 : 60,
    );
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [services, fullQuery, limit, query.length, indexVersion]);

  const semanticReady = semanticStatus.phase === 'ready';
  useEffect(() => {
    const text = query.trim();
    if (!semanticReady || trash || text.length < 3 || !result) {
      setRelated([]);
      return;
    }
    let alive = true;
    const literal = result.hits.map((h) => h.id);
    const timer = setTimeout(() => {
      void services.semantic.query(text, 12, literal).then((found) => {
        if (!alive || !found) return;
        const blocks = services.store.getState().blocks;
        setRelated(
          found
            .map(({ id, score }): SearchHit | null => {
              const block = blocks.get(id as BlockId);
              if (!block || block.deletedAt !== null) return null;
              if (kind && block.content.kind !== kind) return null;
              return {
                id,
                kind: block.content.kind,
                title: contentTitle(block.content),
                language: null,
                updatedAt: block.updatedAt,
                score,
                field: 'body',
                match: 'recent',
                snippet: { text: '', highlights: [] },
              };
            })
            .filter((h): h is SearchHit => h !== null)
            .slice(0, 6),
        );
      });
    }, 220);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [services, semanticReady, query, trash, kind, result]);

  const visualReady = visualStatus.phase === 'ready';
  useEffect(() => {
    const text = query.trim();
    if (!visualReady || trash || text.length < 3 || !result || (kind && kind !== 'image')) {
      setPhotos([]);
      return;
    }
    let alive = true;
    const shown = [...result.hits.map((h) => h.id), ...related.map((h) => h.id)];
    const timer = setTimeout(() => {
      void services.visual.query(text, 8, shown).then((found) => {
        if (!alive || !found) return;
        const blocks = services.store.getState().blocks;
        setPhotos(
          found.flatMap(({ id, score }): SearchHit[] => {
            const block = blocks.get(id as BlockId);
            if (!block || block.deletedAt !== null || block.content.kind !== 'image') return [];
            return [
              {
                id,
                kind: 'image',
                title: contentTitle(block.content),
                language: null,
                updatedAt: block.updatedAt,
                score,
                field: 'body',
                match: 'recent',
                snippet: { text: '', highlights: [] },
              },
            ];
          }),
        );
      });
    }, 260);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [services, visualReady, query, trash, kind, result, related]);

  useEffect(() => setActive(0), [fullQuery]);

  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const remember = () => {
    const q = query.trim();
    if (q.length < 2) return;
    const recent = [q, ...settings.recentSearches.filter((r) => r !== q)].slice(0, 8);
    void services.updateSettings({ recentSearches: recent });
  };

  const open = (hit: SearchHit | undefined, mode: 'reveal' | 'editor') => {
    if (!hit) return;
    remember();
    close();
    const id = hit.id as BlockId;
    if (trash) {
      useUi.getState().setListFilter({ trash: true, kind: null });
      useUi.getState().setView('list');
      useUi.getState().select([id]);
      return;
    }
    if (mode === 'editor') {
      const c = services.store.getState().blocks.get(id)?.content;
      useUi.getState().openDialog({
        type: 'focus',
        id,
        page: c?.kind === 'file' ? pdfMatchingPages(c.text, query)[0] : undefined,
        query,
      });
    } else actions.reveal(id);
  };

  const literalHits = useMemo(() => result?.hits ?? [], [result]);
  const hits = useMemo(
    () => [...literalHits, ...related, ...photos],
    [literalHits, related, photos],
  );
  const photoStart = literalHits.length + related.length;
  const activeHit = hits[active];
  const empty = query.trim().length === 0 && !kind && !trash;

  return (
    <Dialog
      open
      onClose={close}
      size="xl"
      placement="top"
      className="search-dialog"
      labelledBy={`${listId}-label`}
    >
      <div className="search-input-row">
        <Search size={18} aria-hidden="true" />
        <label id={`${listId}-label`} className="sr-only" htmlFor={`${listId}-input`}>
          {t('search.title')}
        </label>
        <input
          id={`${listId}-input`}
          autoFocus
          className="search-input"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={activeHit ? `${listId}-${active}` : undefined}
          aria-autocomplete="list"
          placeholder={t('search.placeholder')}
          value={query}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(40);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(hits.length - 1, a + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              open(activeHit, e.metaKey || e.ctrlKey ? 'editor' : 'reveal');
            }
          }}
        />
        {query.trim().length > 1 && (
          <button
            type="button"
            className="chip"
            onClick={() => {
              const name = query.trim().slice(0, 60);
              const full = fullQuery.trim();
              if (!settings.collections.some((c) => c.query === full)) {
                void services.updateSettings({
                  collections: [
                    ...settings.collections,
                    { id: crypto.randomUUID(), name, query: full },
                  ].slice(-24),
                });
              }
              useUi
                .getState()
                .toast({ message: t('collections.saved', { name }), tone: 'success' });
            }}
          >
            <Bookmark size={13} aria-hidden="true" />
            {t('collections.save')}
          </button>
        )}
        {query && (
          <button
            type="button"
            className="ui-icon-btn"
            data-size="sm"
            aria-label={t('common.remove')}
            onClick={() => setQuery('')}
          >
            <X size={14} />
          </button>
        )}
      </div>
      <div className="search-filters" role="group" aria-label={t('list.filter')}>
        <button
          type="button"
          className="chip"
          aria-pressed={kind === null}
          onClick={() => setKind(null)}
        >
          {t('search.all')}
        </button>
        {FILTERS.map((k) => (
          <button
            key={k}
            type="button"
            className="chip"
            aria-pressed={kind === k}
            onClick={() => setKind(kind === k ? null : k)}
          >
            <KindIcon kind={k} size={13} />
            {t(`kinds.${k}`)}
          </button>
        ))}
        <span className="chip-sep" aria-hidden="true" />
        <button
          type="button"
          className="chip"
          aria-pressed={trash}
          onClick={() => setTrash(!trash)}
        >
          <Trash2 size={13} aria-hidden="true" />
          {t('search.trash')}
        </button>
      </div>
      <div className="search-body">
        <div className="search-results" ref={listRef}>
          {empty && settings.recentSearches.length > 0 && (
            <div className="search-recent">
              <div className="search-section-head">
                <span>{t('search.recent')}</span>
                <button
                  type="button"
                  className="link-button"
                  onClick={() => void services.updateSettings({ recentSearches: [] })}
                >
                  {t('search.clearRecent')}
                </button>
              </div>
              <div className="search-recent-list">
                {settings.recentSearches.map((r) => (
                  <button key={r} type="button" className="chip" onClick={() => setQuery(r)}>
                    {r}
                  </button>
                ))}
              </div>
            </div>
          )}
          {empty && hits.length > 0 && (
            <div className="search-section-head">{t('search.recentItems')}</div>
          )}
          <div id={listId} role="listbox" aria-label={t('search.title')}>
            {hits.map((hit, i) => (
              <Fragment key={hit.id}>
                {i === literalHits.length && related.length > 0 && (
                  <div
                    key="semantic-head"
                    role="presentation"
                    className="search-section-head semantic-head"
                  >
                    <span>
                      <Sparkles size={13} aria-hidden="true" /> {t('semantic.section')}
                    </span>
                    <span className="muted small">{t('semantic.sectionHint')}</span>
                  </div>
                )}
                {i === photoStart && photos.length > 0 && (
                  <div role="presentation" className="search-section-head semantic-head">
                    <span>
                      <Images size={13} aria-hidden="true" /> {t('visual.section')}
                    </span>
                    <span className="muted small">{t('visual.sectionHint')}</span>
                  </div>
                )}
                <div
                  key={hit.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  data-index={i}
                  className="search-hit"
                  onPointerMove={() => setActive(i)}
                  onClick={() => open(hit, 'reveal')}
                >
                  <span className="search-hit-icon">
                    {i >= photoStart ? (
                      <PhotoThumb id={hit.id as BlockId} />
                    ) : (
                      <KindIcon kind={hit.kind} size={15} />
                    )}
                  </span>
                  <span className="search-hit-main">
                    <span className="search-hit-title">{hit.title || t('common.untitled')}</span>
                    {hit.snippet.text && hit.snippet.text !== hit.title && (
                      <span className="search-hit-snippet">
                        <Highlighted text={hit.snippet.text} ranges={hit.snippet.highlights} />
                      </span>
                    )}
                  </span>
                  <span className="search-hit-meta">
                    {i >= photoStart ? (
                      <span className="badge" data-tone="semantic">
                        {t('visual.badge')}
                      </span>
                    ) : i >= literalHits.length ? (
                      <span className="badge" data-tone="semantic">
                        {t('semantic.badge')}
                      </span>
                    ) : hit.field === 'ocr' ? (
                      <span className="badge">{t('search.via.ocr')}</span>
                    ) : hit.match === 'literal' ? (
                      <span className="badge">{t('search.via.literal')}</span>
                    ) : null}
                    {hit.kind === 'file' && <PageBadge id={hit.id as BlockId} query={query} />}
                    {hit.language && <span className="badge">{hit.language}</span>}
                    <time dateTime={new Date(hit.updatedAt).toISOString()}>
                      {formatRelative(t.locale, hit.updatedAt)}
                    </time>
                  </span>
                </div>
              </Fragment>
            ))}
          </div>
          {result && hits.length === 0 && !empty && (
            <div className="search-empty" role="status">
              <strong>{t('search.noResults', { query: query || fullQuery })}</strong>
              <span>{t('search.noResultsHint')}</span>
              <span className="muted small">{t('search.syntax')}</span>
            </div>
          )}
          {result && result.total > hits.length && (
            <button type="button" className="search-more" onClick={() => setLimit(limit + 40)}>
              {t('search.showMore')}
            </button>
          )}
        </div>
        <aside className="search-preview" aria-label={t('search.preview')}>
          {activeHit ? <Preview id={activeHit.id as BlockId} /> : null}
        </aside>
      </div>
      <footer className="search-footer">
        <span className="search-local">
          <ShieldCheck size={13} aria-hidden="true" />
          {t('search.local')} · {t('search.indexed', { count: indexed })}
          {result && !empty && <> · {t('search.results', { count: result.total })}</>}
          {ocrStatus.pending > 0 && <> · {t('ocr.coverage', { count: ocrStatus.pending })}</>}
        </span>
        <span className="search-keys" aria-hidden="true">
          <Kbd shortcut="arrowup" />
          <Kbd shortcut="arrowdown" /> {t('search.navigate')}
          <Kbd shortcut="enter" /> {t('search.reveal')}
          <Kbd shortcut="mod+enter" /> {t('search.openEditor')}
          <Kbd shortcut="escape" /> {t('search.close')}
        </span>
      </footer>
      <div className="sr-only" role="status" aria-live="polite">
        {result && !empty ? t('search.results', { count: result.total }) : ''}
      </div>
    </Dialog>
  );
}

function PhotoThumb({ id }: { id: BlockId }) {
  const block = useDoc((s) => s.blocks.get(id));
  const assetId = block?.content.kind === 'image' ? block.content.assetId : null;
  return assetId ? <AssetThumb assetId={assetId} /> : <KindIcon kind="image" size={15} />;
}

function AssetThumb({ assetId }: { assetId: Parameters<typeof useAssetUrl>[0] }) {
  const { url } = useAssetUrl(assetId);
  return url ? (
    <img className="search-hit-thumb" src={url} alt="" decoding="async" />
  ) : (
    <KindIcon kind="image" size={15} />
  );
}
