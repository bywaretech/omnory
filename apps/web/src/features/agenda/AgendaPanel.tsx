import { type Block, type BlockId, contentTitle, contentToPlainText } from '@omnory/domain';
import { Button, IconButton } from '@omnory/ui';
import { BellRing, CalendarClock, Check, Crosshair, Pencil } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useDoc, useServices } from '../../app/services';
import { formatDue, useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { KindIcon } from '../blocks/KindIcon';
import { FacetBar } from '../tags/FacetBar';
import { matchesFacets } from '../tags/facets';

type Bucket = 'overdue' | 'today' | 'tomorrow' | 'week' | 'later';
const BUCKETS: readonly Bucket[] = ['overdue', 'today', 'tomorrow', 'week', 'later'];
const DAY = 86_400_000;

const startOfDay = (at: number) => {
  const d = new Date(at);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

function bucketForDue(due: number, now: number): Bucket {
  const today = startOfDay(now);
  if (due < now) return 'overdue';
  if (due < today + DAY) return 'today';
  if (due < today + 2 * DAY) return 'tomorrow';
  if (due < today + 8 * DAY) return 'week';
  return 'later';
}

function progress(block: Block): string | null {
  if (block.content.kind !== 'checklist' || block.content.items.length === 0) return null;
  const done = block.content.items.filter((i) => i.done).length;
  return `${done}/${block.content.items.length}`;
}

export function AgendaPanel() {
  const t = useT();
  const actions = useActions();
  const services = useServices();
  const blocks = useDoc((s) => s.blocks);
  const facets = useUi((s) => s.facets);
  const [day, setDay] = useState<number | null>(null);
  const now = Date.now();
  const today = startOfDay(now);

  const scheduled = useMemo(
    () =>
      [...blocks.values()]
        .filter((b) => b.deletedAt === null && b.dueAt != null && matchesFacets(b, facets))
        .sort((a, b) => a.dueAt! - b.dueAt!),
    [blocks, facets],
  );

  const strip = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const start = today + i * DAY;
        const count = scheduled.filter((b) => b.dueAt! >= start && b.dueAt! < start + DAY).length;
        return { start, count };
      }),
    [scheduled, today],
  );

  const groups = useMemo(() => {
    const visible =
      day === null ? scheduled : scheduled.filter((b) => b.dueAt! >= day && b.dueAt! < day + DAY);
    const map = new Map<Bucket, Block[]>(BUCKETS.map((b) => [b, []]));
    for (const block of visible) map.get(bucketForDue(block.dueAt!, now))!.push(block);
    return BUCKETS.map((key) => ({ key, items: map.get(key)! })).filter((g) => g.items.length > 0);
  }, [scheduled, day, now]);

  const complete = (id: BlockId) => {
    services.commands.setDue([id], null);
    useUi.getState().toast({
      message: t('daily.agenda.markDone'),
      tone: 'success',
      duration: 4000,
      action: { label: t('common.undo'), run: () => actions.undo() },
    });
  };

  return (
    <>
      <header className="timeline-header">
        <div>
          <h1>
            <CalendarClock size={18} aria-hidden="true" /> {t('daily.agenda.tab')}
          </h1>
          <p>{t('timeline.subtitle')}</p>
        </div>
      </header>
      <div className="agenda-strip" role="group" aria-label={t('daily.agenda.week')}>
        {strip.map(({ start, count }) => {
          const date = new Date(start);
          const active = day === start;
          return (
            <button
              key={start}
              type="button"
              className="agenda-day"
              aria-pressed={active}
              data-today={start === today || undefined}
              onClick={() => setDay(active ? null : start)}
            >
              <span className="agenda-day-name">
                {new Intl.DateTimeFormat(t.locale, { weekday: 'short' }).format(date)}
              </span>
              <span className="agenda-day-num">{date.getDate()}</span>
              <span className="agenda-day-dots" aria-label={String(count)}>
                {Array.from({ length: Math.min(count, 4) }, (_, i) => (
                  <i key={i} />
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <FacetBar />
      <div className="timeline-scroll">
        {groups.length === 0 ? (
          <div className="timeline-empty" role="status">
            <CalendarClock size={24} aria-hidden="true" />
            <p>{t('daily.agenda.empty')}</p>
          </div>
        ) : (
          groups.map(({ key, items }) => (
            <section key={key} className="timeline-group" data-bucket={key}>
              <h2>
                {t(`daily.agenda.${key}`)} <span>{items.length}</span>
              </h2>
              <ol className="timeline-list">
                {items.map((block) => {
                  const title =
                    contentTitle(block.content).slice(0, 120) || t(`kinds.${block.content.kind}`);
                  const excerpt = contentToPlainText(block.content).replace(/\s+/g, ' ').trim();
                  const done = progress(block);
                  return (
                    <li key={block.id} className="timeline-card agenda-card" data-bucket={key}>
                      <button
                        type="button"
                        className="agenda-check"
                        aria-label={`${t('daily.agenda.markDone')}: ${title}`}
                        title={t('daily.agenda.markDone')}
                        onClick={() => complete(block.id)}
                      >
                        <Check size={13} aria-hidden="true" />
                      </button>
                      <div className="timeline-card-body">
                        <div className="timeline-card-head">
                          <strong>
                            <KindIcon kind={block.content.kind} size={13} /> {title}
                          </strong>
                          <time
                            className="agenda-when"
                            dateTime={new Date(block.dueAt!).toISOString()}
                          >
                            {block.remind && <BellRing size={11} aria-hidden="true" />}
                            {formatDue(t.locale, block.dueAt!, now)}
                          </time>
                        </div>
                        {(excerpt && excerpt !== title) || done ? (
                          <p className="timeline-excerpt">
                            {done && <span className="agenda-progress">{done}</span>}
                            {excerpt !== title ? excerpt.slice(0, 140) : ''}
                          </p>
                        ) : null}
                      </div>
                      <div className="timeline-card-actions">
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Pencil size={13} aria-hidden="true" />}
                          onClick={() =>
                            useUi.getState().openDialog({ type: 'due', ids: [block.id] })
                          }
                        >
                          {t('daily.due.label')}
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
