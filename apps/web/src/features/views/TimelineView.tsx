import {
  BLOCK_KINDS,
  contentTitle,
  contentToPlainText,
  type AssetId,
  type Block,
  type BlockKind,
} from '@omnory/domain';
import { Button, IconButton } from '@omnory/ui';
import { CalendarClock, CalendarDays, Crosshair, Expand, History } from 'lucide-react';
import { AgendaPanel } from '../agenda/AgendaPanel';
import { matchesFacets } from '../tags/facets';
import { useMemo, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useDoc } from '../../app/services';
import { formatDateTime, formatRelative, useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { KindIcon } from '../blocks/KindIcon';
import { useAssetUrl } from '../blocks/useAssetUrl';

function TimelineThumb({ assetId, kind }: { assetId: AssetId; kind: BlockKind }) {
  const { url } = useAssetUrl(assetId);
  return url ? (
    <img className="timeline-thumb-img" src={url} alt="" draggable={false} />
  ) : (
    <KindIcon kind={kind} size={15} />
  );
}

type BucketKey = 'today' | 'yesterday' | 'thisWeek' | 'older';

function bucketFor(timestamp: number, now: Date): BucketKey {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayMs = 86_400_000;
  if (timestamp >= startOfToday) return 'today';
  if (timestamp >= startOfToday - dayMs) return 'yesterday';
  if (timestamp >= startOfToday - 7 * dayMs) return 'thisWeek';
  return 'older';
}

type Tab = 'agenda' | 'history';
const TAB_KEY = 'omnory.timeline.tab';

export default function TimelineView() {
  const t = useT();
  const [tab, setTab] = useState<Tab>(() => {
    try {
      return localStorage.getItem(TAB_KEY) === 'history' ? 'history' : 'agenda';
    } catch {
      return 'agenda';
    }
  });
  const choose = (next: Tab) => {
    setTab(next);
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      /* storage unavailable */
    }
  };
  return (
    <div className="timeline-view">
      <div className="timeline-tabs" role="tablist" aria-label={t('timeline.title')}>
        {(['agenda', 'history'] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className="timeline-tab"
            onClick={() => choose(id)}
          >
            {id === 'agenda' ? (
              <CalendarClock size={14} aria-hidden="true" />
            ) : (
              <History size={14} aria-hidden="true" />
            )}
            {t(`daily.agenda.${id === 'agenda' ? 'tab' : 'history'}`)}
          </button>
        ))}
      </div>
      {tab === 'agenda' ? <AgendaPanel /> : <HistoryPanel />}
    </div>
  );
}

function HistoryPanel() {
  const t = useT();
  const actions = useActions();
  const blocks = useDoc((s) => s.blocks);
  const facets = useUi((s) => s.facets);
  const [kindFilter, setKindFilter] = useState<BlockKind | null>(null);

  const grouped = useMemo(() => {
    const now = new Date();
    const items = [...blocks.values()]
      .filter(
        (b) =>
          b.deletedAt === null &&
          b.content.kind !== 'frame' &&
          (!kindFilter || b.content.kind === kindFilter) &&
          matchesFacets(b, facets),
      )
      .sort((a, b) => b.updatedAt - a.updatedAt);

    const map: Record<BucketKey, Block[]> = {
      today: [],
      yesterday: [],
      thisWeek: [],
      older: [],
    };
    for (const block of items) map[bucketFor(block.updatedAt, now)].push(block);
    return (['today', 'yesterday', 'thisWeek', 'older'] as const)
      .filter((key) => map[key].length > 0)
      .map((key) => ({ key, items: map[key] }));
  }, [blocks, kindFilter, facets]);

  const availableKinds = useMemo(() => {
    const set = new Set<BlockKind>();
    for (const b of blocks.values()) if (b.deletedAt === null) set.add(b.content.kind);
    return BLOCK_KINDS.filter((k) => set.has(k));
  }, [blocks]);

  return (
    <>
      <header className="timeline-header">
        <div>
          <h1>
            <CalendarDays size={18} aria-hidden="true" /> {t('timeline.title')}
          </h1>
          <p>{t('timeline.subtitle')}</p>
        </div>
        <div className="timeline-filters" role="group" aria-label={t('timeline.title')}>
          <button
            type="button"
            className="chip"
            aria-pressed={kindFilter === null}
            onClick={() => setKindFilter(null)}
          >
            {t('timeline.allKinds')}
          </button>
          {availableKinds.map((kind) => (
            <button
              key={kind}
              type="button"
              className="chip"
              aria-pressed={kindFilter === kind}
              onClick={() => setKindFilter(kind === kindFilter ? null : kind)}
            >
              <KindIcon kind={kind} size={12} />
              <span>{t(`kinds.${kind}`)}</span>
            </button>
          ))}
        </div>
      </header>

      <div className="timeline-scroll">
        {grouped.length === 0 ? (
          <div className="timeline-empty" role="status">
            <CalendarDays size={24} aria-hidden="true" />
            <p>{t('timeline.empty')}</p>
          </div>
        ) : (
          grouped.map(({ key, items }) => (
            <section key={key} className="timeline-group">
              <h2>
                {t(`timeline.${key}`)} <span>{items.length}</span>
              </h2>
              <ol className="timeline-list">
                {items.map((block) => {
                  const title =
                    contentTitle(block.content).slice(0, 120) || t(`kinds.${block.content.kind}`);
                  const excerpt = contentToPlainText(block.content).replace(/\s+/g, ' ').trim();
                  const thumb =
                    block.content.kind === 'image'
                      ? block.content.assetId
                      : block.content.kind === 'file'
                        ? block.content.preview
                        : null;
                  return (
                    <li key={block.id} className="timeline-card" data-presence-item={block.id}>
                      <span className="timeline-thumb" aria-hidden="true">
                        {thumb ? (
                          <TimelineThumb assetId={thumb} kind={block.content.kind} />
                        ) : (
                          <KindIcon kind={block.content.kind} size={16} />
                        )}
                      </span>
                      <div className="timeline-card-body">
                        <div className="timeline-card-head">
                          <strong>{title}</strong>
                          <time
                            dateTime={new Date(block.updatedAt).toISOString()}
                            title={formatDateTime(t.locale, block.updatedAt)}
                          >
                            {formatRelative(t.locale, block.updatedAt)}
                          </time>
                        </div>
                        {excerpt && excerpt !== title && (
                          <p className="timeline-excerpt">{excerpt.slice(0, 160)}</p>
                        )}
                      </div>
                      <div className="timeline-card-actions">
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Expand size={13} aria-hidden="true" />}
                          onClick={() =>
                            useUi.getState().openDialog({ type: 'focus', id: block.id })
                          }
                        >
                          {t('timeline.open')}
                        </Button>
                        <IconButton
                          size="sm"
                          label={t('timeline.reveal')}
                          icon={<Crosshair size={14} />}
                          onClick={() => {
                            useUi.getState().setView('canvas');
                            actions.reveal(block.id);
                          }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))
        )}
      </div>
    </>
  );
}
