import { useFieldPresence } from '../presence/fields';
import { LiveInput } from '../presence/LiveInput';
import { orderedTableRows } from '@omnory/domain';
import { Button } from '@omnory/ui';
import { Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import type { BlockProps } from './BlockContent';
import { TableSortControls } from './TableSortControls';

function useExit(surface: string) {
  const actions = useActions();
  return () => (surface === 'focus' ? useUi.getState().closeDialog() : actions.stopEditing());
}

export function TableBlock(props: BlockProps<'table'>) {
  return props.editing ? <TableEditor {...props} /> : <TablePreview {...props} />;
}

function TablePreview({ block, surface }: BlockProps<'table'>) {
  const selected = useUi((s) => s.selection.has(block.id));
  const { content } = block;
  const presence = useFieldPresence(block.id);
  const rows = orderedTableRows(content);
  const [head, ...body] = rows;
  return (
    <div
      className="block-body block-table"
      data-sort-controls={
        (!block.locked && surface !== 'preview' && (selected || surface === 'focus')) || undefined
      }
    >
      <table>
        {content.header && head && (
          <thead>
            <tr>
              {head.cells.map((cell, i) => (
                <th
                  {...presence.mark(`cell:${head.sourceIndex}:${i}`)}
                  key={i}
                  scope="col"
                  aria-sort={
                    content.sort?.column === i
                      ? content.sort.direction === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : undefined
                  }
                >
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {(content.header ? body : rows).map(({ cells, sourceIndex }) => (
            <tr key={sourceIndex}>
              {cells.map((cell, c) => (
                <td key={c} {...presence.mark(`cell:${sourceIndex}:${c}`)}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!block.locked && surface !== 'preview' && (selected || surface === 'focus') && (
        <TableSortControls block={block} />
      )}
    </div>
  );
}

function TableEditor({ block, surface }: BlockProps<'table'>) {
  const t = useT();
  const actions = useActions();
  const exit = useExit(surface);
  const { content } = block;
  const presence = useFieldPresence(block.id);
  const width = Math.max(1, ...content.rows.map((r) => r.length));
  const rows = content.rows.map((r) =>
    r.length === width ? r : [...r, ...Array<string>(width - r.length).fill('')],
  );
  const [initialOrder, setOrder] = useState(() =>
    orderedTableRows(content).map((r) => r.sourceIndex),
  );
  const seen = new Set(initialOrder);
  const order = [
    ...initialOrder.filter((i) => i < rows.length),
    ...rows.map((_, i) => i).filter((i) => !seen.has(i)),
  ];
  const visibleOrder =
    content.header && rows.length > 0 ? [0, ...order.filter((i) => i !== 0)] : order;
  const setRows = (next: string[][]) =>
    actions.updateContent(block.id, {
      ...content,
      rows: next,
      ...(content.sort && content.sort.column >= Math.max(0, ...next.map((r) => r.length))
        ? { sort: null }
        : {}),
    });

  return (
    <div
      className="block-body block-table editing"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          exit();
        }
      }}
    >
      <table>
        <tbody>
          {visibleOrder.map((r, visualIndex) => {
            const row = rows[r]!;
            return (
              <tr key={r} data-header={(content.header && r === 0) || undefined}>
                {row.map((cell, c) => (
                  <td key={c} {...presence.mark(`cell:${r}:${c}`)}>
                    <LiveInput
                      value={cell}
                      {...presence.track(`cell:${r}:${c}`)}
                      autoFocus={visualIndex === 0 && c === 0}
                      aria-label={t('block.cell', { row: visualIndex + 1, col: c + 1 })}
                      onChange={(e) =>
                        setRows(
                          rows.map((rr, ri) =>
                            ri === r ? rr.map((cc, ci) => (ci === c ? e.target.value : cc)) : rr,
                          ),
                        )
                      }
                      onPaste={(e) => {
                        const text = e.clipboardData.getData('text/plain');
                        if (!text.includes('\t') && !text.includes('\n')) return;
                        e.preventDefault();
                        const pasted = text
                          .replace(/\r/g, '')
                          .replace(/\n$/, '')
                          .split('\n')
                          .map((line) => line.split('\t'));
                        const next = rows.map((rr) => [...rr]);
                        pasted.forEach((pr, i) => {
                          const destination = visibleOrder[visualIndex + i] ?? next.length;
                          next[destination] ??= Array<string>(width).fill('');
                          pr.forEach((value, j) => {
                            const row2 = next[destination]!;
                            while (row2.length <= c + j) row2.push('');
                            row2[c + j] = value;
                          });
                        });
                        const w2 = Math.max(...next.map((x) => x.length));
                        setRows(next.map((x) => [...x, ...Array<string>(w2 - x.length).fill('')]));
                      }}
                    />
                    {presence.carets(`cell:${r}:${c}`)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="table-actions">
        <Button
          size="sm"
          variant="ghost"
          icon={<Plus size={13} aria-hidden="true" />}
          onClick={() => setRows([...rows, Array<string>(width).fill('')])}
        >
          {t('block.addRow')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          icon={<Plus size={13} aria-hidden="true" />}
          onClick={() => setRows(rows.map((r) => [...r, '']))}
        >
          {t('block.addColumn')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          icon={<Minus size={13} aria-hidden="true" />}
          disabled={rows.length <= 1}
          onClick={() => {
            const last = visibleOrder.at(-1)!;
            setRows(rows.filter((_, i) => i !== last));
            setOrder(order.filter((i) => i !== last).map((i) => (i > last ? i - 1 : i)));
          }}
        >
          {t('block.removeRow')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          icon={<Minus size={13} aria-hidden="true" />}
          disabled={width <= 1}
          onClick={() => setRows(rows.map((r) => r.slice(0, -1)))}
        >
          {t('block.removeColumn')}
        </Button>
        <label className="table-header-toggle">
          <input
            type="checkbox"
            checked={content.header}
            onChange={(e) =>
              actions.updateContent(block.id, { ...content, header: e.target.checked })
            }
          />
          {t('block.headerRow')}
        </label>
      </div>
      <TableSortControls
        block={block}
        inline
        onSorted={(sort) =>
          setOrder(orderedTableRows({ ...content, sort }).map((r) => r.sourceIndex))
        }
      />
    </div>
  );
}
