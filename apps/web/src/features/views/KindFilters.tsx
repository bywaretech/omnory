import { Bookmark, Trash2, X } from 'lucide-react';
import { useServices, useVaultSettings } from '../../app/services';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { KindIcon } from '../blocks/KindIcon';

const KINDS = ['text', 'code', 'image', 'file', 'link', 'checklist', 'table', 'ink'] as const;

export function KindFilters({ showTrash = true }: { showTrash?: boolean }) {
  const t = useT();
  const filter = useUi((s) => s.listFilter);
  const set = useUi((s) => s.setListFilter);
  const services = useServices();
  const { collections } = useVaultSettings();
  return (
    <div className="search-filters" role="group" aria-label={t('list.filter')}>
      {collections.map((collection) => (
        <span key={collection.id} className="chip-group">
          <button
            type="button"
            className="chip"
            title={collection.query}
            aria-pressed={filter.collection === collection.id}
            onClick={() =>
              set({
                collection: filter.collection === collection.id ? null : collection.id,
                trash: false,
              })
            }
          >
            <Bookmark size={13} aria-hidden="true" />
            {collection.name}
          </button>
          <button
            type="button"
            className="chip-remove"
            aria-label={t('collections.remove', { name: collection.name })}
            onClick={() => {
              if (filter.collection === collection.id) set({ collection: null });
              void services.updateSettings({
                collections: collections.filter((c) => c.id !== collection.id),
              });
            }}
          >
            <X size={11} aria-hidden="true" />
          </button>
        </span>
      ))}
      {collections.length > 0 && <span className="chip-sep" aria-hidden="true" />}
      <button
        type="button"
        className="chip"
        aria-pressed={filter.kind === null}
        onClick={() => set({ kind: null })}
      >
        {t('search.all')}
      </button>
      {KINDS.map((k) => (
        <button
          key={k}
          type="button"
          className="chip"
          aria-pressed={filter.kind === k}
          onClick={() => set({ kind: filter.kind === k ? null : k })}
        >
          <KindIcon kind={k} size={13} />
          {t(`kinds.${k}`)}
        </button>
      ))}
      {showTrash && (
        <>
          <span className="chip-sep" aria-hidden="true" />
          <button
            type="button"
            className="chip"
            aria-pressed={filter.trash}
            onClick={() => set({ trash: !filter.trash })}
          >
            <Trash2 size={13} aria-hidden="true" />
            {t('trash.title')}
          </button>
        </>
      )}
    </div>
  );
}
