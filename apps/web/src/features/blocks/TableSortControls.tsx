import { useCanvasToolbarPosition } from './useCanvasToolbarPosition';
import type { Block, TableContent, TableSort } from '@omnory/domain';
import { Button } from '@omnory/ui';
import { ArrowDownAZ, ArrowUpAZ } from 'lucide-react';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';

type TableBlock = Block & { content: TableContent };

export function TableSortControls({
  block,
  inline = false,
  onSorted,
}: {
  block: TableBlock;
  inline?: boolean;
  onSorted?: (sort: TableSort | null) => void;
}) {
  const toolbarRef = useCanvasToolbarPosition(!inline && !block.locked);
  const services = useServices();
  const t = useT();
  const { content } = block;
  const sort = content.sort;
  const width = Math.max(0, ...content.rows.map((r) => r.length));
  const setSort = (next: TableSort | null) => {
    if (block.locked) return;
    onSorted?.(next);
    if (!inline) services.revisions.begin(block);
    services.store.sealCoalescing();
    services.commands.updateContent(block.id, { ...content, sort: next }, `table-sort:${block.id}`);
    services.store.sealCoalescing();
    if (!inline)
      void services.revisions.end(services.store.getState().blocks.get(block.id)).catch(() => {
        useUi.getState().toast({ message: t('table.historyError'), tone: 'danger' });
      });
  };
  if (block.locked) return null;
  return (
    <div
      ref={toolbarRef}
      className="table-sort"
      data-inline={inline || undefined}
      data-stop-canvas
      role="group"
      aria-label={t('table.controls')}
    >
      <label className="ui-field">
        <span className="ui-label">{t('table.sort')}</span>
        <select
          className="ui-select"
          value={sort?.column ?? -1}
          onChange={(event) => {
            const column = Number(event.target.value);
            setSort(
              column < 0
                ? null
                : {
                    column,
                    direction: sort?.direction ?? 'asc',
                    mode: sort?.mode ?? 'text',
                    locale: t.locale,
                  },
            );
          }}
        >
          <option value={-1}>{t('table.originalOrder')}</option>
          {Array.from({ length: width }, (_, i) => (
            <option key={i} value={i}>
              {(content.header && content.rows[0]?.[i]) || t('table.column', { n: i + 1 })}
            </option>
          ))}
        </select>
      </label>
      <label className="ui-field">
        <span className="ui-label">{t('table.mode')}</span>
        <select
          className="ui-select"
          value={sort?.mode ?? 'text'}
          disabled={!sort}
          onChange={(e) => sort && setSort({ ...sort, mode: e.target.value as TableSort['mode'] })}
        >
          <option value="text">{t('table.text')}</option>
          <option value="number">{t('table.number')}</option>
        </select>
      </label>
      <Button
        size="sm"
        disabled={!sort}
        icon={sort?.direction === 'desc' ? <ArrowUpAZ size={14} /> : <ArrowDownAZ size={14} />}
        onClick={() =>
          sort && setSort({ ...sort, direction: sort.direction === 'asc' ? 'desc' : 'asc' })
        }
      >
        {t(sort?.direction === 'desc' ? 'table.descending' : 'table.ascending')}
      </Button>
    </div>
  );
}
