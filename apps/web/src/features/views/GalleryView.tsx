import { useMemo, useState } from 'react';
import { Pin } from 'lucide-react';
import { FacetBar } from '../tags/FacetBar';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { BlockContent } from '../blocks/BlockContent';
import { KindFilters } from './KindFilters';
import { useFilteredBlocks } from './ListView';
import { contentTitle } from '@omnory/domain';
import { Button } from '@omnory/ui';

const PAGE = 120;

export default function GalleryView() {
  const t = useT();
  const filter = useUi((s) => s.listFilter);
  const filtered = useFilteredBlocks(filter.kind, false, filter.collection);
  const blocks = useMemo(
    () => [...filtered.filter((b) => b.pinned), ...filtered.filter((b) => !b.pinned)],
    [filtered],
  );
  const [count, setCount] = useState(PAGE);
  return (
    <div className="gallery-view">
      <header className="view-header">
        <div>
          <h1>{t('topbar.gallery')}</h1>
          <span className="muted">{t('list.count', { count: blocks.length })}</span>
        </div>
        <KindFilters showTrash={false} />
      </header>
      <FacetBar />
      <div className="gallery-scroll">
        {blocks.length === 0 && <p className="view-empty">{t('list.empty')}</p>}
        <ul className="masonry" aria-label={t('topbar.gallery')}>
          {blocks.slice(0, count).map((block) => (
            <li key={block.id}>
              <div
                role="button"
                tabIndex={0}
                className="gallery-card"
                data-presence-item={block.id}
                data-kind={block.content.kind}
                data-color={block.color ?? undefined}
                aria-label={`${t(`kinds.${block.content.kind}`)}: ${contentTitle(block.content) || t('common.untitled')}`}
                onClick={() => useUi.getState().openDialog({ type: 'focus', id: block.id })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    useUi.getState().openDialog({ type: 'focus', id: block.id });
                  }
                }}
              >
                <BlockContent block={block} editing={false} surface="preview" />
                {block.pinned && (
                  <span className="gallery-pin" title={t('daily.pin.badge')}>
                    <Pin size={12} aria-hidden="true" />
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
        {blocks.length > count && (
          <div className="gallery-more">
            <Button onClick={() => setCount(count + PAGE)}>{t('search.showMore')}</Button>
          </div>
        )}
      </div>
    </div>
  );
}
