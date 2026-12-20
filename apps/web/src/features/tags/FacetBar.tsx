import { COLOR_TAGS } from '@omnory/domain';
import { ChevronLeft, Hash, Pin, X } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import { facetsActive, EMPTY_FACETS, useUi } from '../../state/ui';
import { useTagCounts } from './facets';

const VISIBLE_TAGS = 8;

export function FacetBar({
  floating = false,
  onCollapse,
}: {
  floating?: boolean;
  onCollapse?: () => void;
}) {
  const t = useT();
  const facets = useUi((s) => s.facets);
  const counts = useTagCounts();
  const [expanded, setExpanded] = useState(false);
  const active = facetsActive(facets);
  const selected = new Set(facets.tags);
  const ordered = [
    ...counts.filter((c) => selected.has(c.tag)),
    ...counts.filter((c) => !selected.has(c.tag)),
  ];
  const shown = expanded ? ordered.slice(0, 40) : ordered.slice(0, VISIBLE_TAGS);
  if (floating && counts.length === 0 && !active) return null;

  return (
    <div
      className="facet-bar"
      data-floating={floating || undefined}
      data-active={active || undefined}
      role="toolbar"
      aria-label={t('daily.tags.title')}
      data-stop-canvas
    >
      <button
        type="button"
        className="facet-chip"
        aria-pressed={facets.pinnedOnly}
        title={t('daily.pin.pinned')}
        onClick={() => useUi.getState().setFacets({ pinnedOnly: !facets.pinnedOnly })}
      >
        <Pin size={12} aria-hidden="true" />
        <span>{t('daily.pin.pinned')}</span>
      </button>
      <span className="facet-colors" role="group" aria-label={t('daily.tags.colors')}>
        {COLOR_TAGS.map((color) => (
          <button
            key={color}
            type="button"
            className="facet-swatch"
            data-color={color}
            aria-pressed={facets.color === color}
            aria-label={t(`colors.${color}`)}
            title={t(`colors.${color}`)}
            onClick={() =>
              useUi.getState().setFacets({ color: facets.color === color ? null : color })
            }
          >
            <span className="swatch" data-color={color} />
          </button>
        ))}
      </span>
      {shown.length > 0 && <span className="chip-sep" aria-hidden="true" />}
      {shown.map(({ tag, count }) => (
        <button
          key={tag}
          type="button"
          className="facet-chip"
          aria-pressed={selected.has(tag)}
          title={t('daily.tags.filterBy', { tag })}
          onClick={() => useUi.getState().toggleTag(tag)}
        >
          <Hash size={11} aria-hidden="true" />
          <span>{tag}</span>
          <span className="facet-count">{count}</span>
        </button>
      ))}
      {ordered.length > VISIBLE_TAGS && (
        <button type="button" className="facet-more" onClick={() => setExpanded((v) => !v)}>
          {expanded ? '−' : `+${ordered.length - VISIBLE_TAGS}`}
        </button>
      )}
      {onCollapse && !active && (
        <button
          type="button"
          className="facet-more"
          aria-label={t('common.close')}
          onClick={onCollapse}
        >
          <ChevronLeft size={13} aria-hidden="true" />
        </button>
      )}
      {active && (
        <button
          type="button"
          className="facet-clear"
          onClick={() => useUi.getState().setFacets(EMPTY_FACETS)}
        >
          <X size={12} aria-hidden="true" />
          {t('daily.tags.clear')}
        </button>
      )}
    </div>
  );
}

const EXPANDED_KEY = 'omnory.facets.expanded';

export function CanvasFacets() {
  const t = useT();
  const active = useUi((s) => facetsActive(s.facets));
  const counts = useTagCounts();
  const [expanded, setExpanded] = useState(() => {
    try {
      return localStorage.getItem(EXPANDED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggle = (next: boolean) => {
    setExpanded(next);
    try {
      localStorage.setItem(EXPANDED_KEY, next ? '1' : '0');
    } catch {
      /* storage unavailable */
    }
  };
  if (expanded || active)
    return (
      <div className="canvas-facets">
        <FacetBar floating onCollapse={() => toggle(false)} />
      </div>
    );
  if (counts.length === 0) return null;
  return (
    <div className="canvas-facets">
      <button
        type="button"
        className="facet-toggle"
        data-stop-canvas
        onClick={() => toggle(true)}
        title={t('daily.tags.title')}
      >
        <Hash size={13} aria-hidden="true" />
        {t('daily.tags.title')}
        <span className="facet-count">{counts.length}</span>
      </button>
    </div>
  );
}
