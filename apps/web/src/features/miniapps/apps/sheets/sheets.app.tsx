import { useI18nStore } from '../../../../i18n';
import { tr } from '../../../../app/tr';
import { detectDelimited, parseDelimited } from '@omnory/transform';
import {
  ArrowDownToLine,
  Columns3,
  Download,
  Eraser,
  Minus,
  Rows3,
  Sheet,
  Sigma,
  Upload,
} from 'lucide-react';
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  cellErrorReason,
  cellName,
  clearRange,
  columnName,
  columnSummary,
  evaluateGrid,
  fillRange,
  formatNumber,
  fromTsv,
  inRect,
  lastFilledRow,
  MAX_COLUMNS,
  MAX_ROWS,
  type MoveKey,
  move,
  pasteBlock,
  type Position,
  rangeSummary,
  readRange,
  type Rect,
  rectName,
  rectOf,
  rectSize,
  removeColumn,
  removeRow,
  setCell,
  toTsv,
} from '../../runtime/sheet';
import type { AppProps } from '../../shell/app-props';
import { AppStatusBar } from '../../shell/app-status-bar';
import {
  AppToolbar,
  ToolbarButton,
  ToolbarFileButton,
  ToolbarGroup,
} from '../../shell/app-toolbar';

const MOVE_KEYS = new Set(['ArrowUp', 'ArrowDown', 'Enter', 'Tab']);
const HISTORY_LIMIT = 100;

type Grid = string[][];
interface Clip {
  text: string;
  origin: Position;
}

const samePosition = (a: Position, b: Position) => a[0] === b[0] && a[1] === b[1];

function cellAt(x: number, y: number): Position | null {
  const cell = document.elementFromPoint(x, y)?.closest<HTMLElement>('td[data-pos]');
  const pos = cell?.dataset['pos']?.split(':').map(Number);
  return pos && pos.length === 2 ? [pos[0]!, pos[1]!] : null;
}

function fillTarget(source: Rect, [row, column]: Position): Rect | null {
  const down = row - source.bottom;
  const right = column - source.right;
  if (down > 0 && down >= right) return { ...source, bottom: row };
  if (right > 0) return { ...source, right: column };
  return null;
}

export function SheetsApp({ doc, save, disabled, report, exportDocument }: AppProps) {
  const locale = useI18nStore((state) => state.locale);
  const cells = doc.cells;
  const rows = cells.length;
  const columns = cells[0]?.length ?? 0;
  const results = useMemo(() => evaluateGrid(cells, locale), [cells, locale]);
  const [selected, setSelected] = useState<Position>([0, 0]);
  const [extent, setExtent] = useState<Position>([0, 0]);
  const [editing, setEditing] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const [fillPreview, setFillPreview] = useState<Rect | null>(null);
  const [dragging, setDragging] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  const history = useRef<{ undo: Grid[]; redo: Grid[] }>({ undo: [], redo: [] });
  const clip = useRef<Clip | null>(null);
  const keepExtent = useRef(false);
  const [row, column] = selected;
  const raw = cells[row]?.[column] ?? '';
  const range = rectOf(selected, extent);
  const size = rectSize(range);
  const multi = size.rows > 1 || size.columns > 1;
  const summary = useMemo(() => columnSummary(results, column), [results, column]);
  const selection = useMemo(() => {
    const rect = rectOf(selected, extent);
    return samePosition(selected, extent) ? null : rangeSummary(results, rect);
  }, [results, selected, extent]);
  const errorReason = useMemo(
    () => (results[row]?.[column]?.error ? cellErrorReason(cells, selected, locale) : null),
    [results, cells, row, column, selected, locale],
  );

  useEffect(() => {
    const clampRow = (r: number) => Math.min(r, Math.max(0, rows - 1));
    const clampColumn = (c: number) => Math.min(c, Math.max(0, columns - 1));
    if (row >= rows || column >= columns) setSelected([clampRow(row), clampColumn(column)]);
    if (extent[0] >= rows || extent[1] >= columns)
      setExtent([clampRow(extent[0]), clampColumn(extent[1])]);
  }, [row, column, extent, rows, columns]);

  useEffect(() => {
    if (!dragging) return;
    const onMove = (event: PointerEvent) => {
      if (!(event.buttons & 1)) return setDragging(false);
      const target = cellAt(event.clientX, event.clientY);
      if (!target) return;
      setExtent((current) => (samePosition(current, target) ? current : target));
      if (!samePosition(target, selected)) {
        const input = document.activeElement as HTMLInputElement | null;
        input?.setSelectionRange?.(input.value.length, input.value.length);
      }
    };
    const stop = () => setDragging(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, [dragging, selected]);

  const commit = (next: Grid, rect?: Rect) => {
    if (disabled) return;
    const stack = history.current;
    stack.undo = [...stack.undo.slice(-HISTORY_LIMIT + 1), cells.map((line) => [...line])];
    stack.redo = [];
    save({ cells: next });
    setSnapshot((current) => (current === null ? null : (next[row]?.[column] ?? '')));
    if (rect) {
      setSelected([rect.top, rect.left]);
      setExtent([rect.bottom, rect.right]);
    }
  };

  const restore = (direction: 'undo' | 'redo') => {
    const stack = history.current;
    console.warn(
      direction,
      stack.undo.length,
      JSON.stringify(stack.undo.map((g) => g.map((l) => l[3]))),
    );
    const from = direction === 'undo' ? stack.undo : stack.redo;
    const previous = from.pop();
    if (!previous) return;
    (direction === 'undo' ? stack.redo : stack.undo).push(cells.map((line) => [...line]));
    save({ cells: previous });
    setSnapshot(previous[row]?.[column] ?? '');
  };

  const focusCell = (target: Position, keep = false) => {
    setSelected(target);
    if (!keep) setExtent(target);
    keepExtent.current = keep;
    grid.current
      ?.querySelector<HTMLInputElement>(`[data-cell="${target[0]}:${target[1]}"]`)
      ?.focus();
    keepExtent.current = false;
  };

  const selectRect = (rect: Rect) => {
    focusCell([rect.top, rect.left]);
    setExtent([rect.bottom, rect.right]);
  };

  const fillDown = () => {
    if (size.rows > 1) {
      commit(fillRange(cells, { ...range, bottom: range.top }, range), range);
    } else if (range.top > 0) {
      commit(fillRange(cells, { ...range, top: range.top - 1, bottom: range.top - 1 }, range));
    }
  };

  const fillRight = () => {
    if (size.columns > 1) {
      commit(fillRange(cells, { ...range, right: range.left }, range), range);
    } else if (range.left > 0) {
      commit(fillRange(cells, { ...range, left: range.left - 1, right: range.left - 1 }, range));
    }
  };

  const recordEdit = () => {
    if (snapshot === null || snapshot === raw) return;
    const stack = history.current;
    stack.undo = [...stack.undo.slice(-HISTORY_LIMIT + 1), setCell(cells, selected, snapshot)];
    stack.redo = [];
    setSnapshot(raw);
  };

  const onCellKey = (event: KeyboardEvent<HTMLInputElement>, position: Position) => {
    const input = event.currentTarget;
    const key = event.key;
    const mod = (event.metaKey || event.ctrlKey) && !event.altKey;
    const unchanged = snapshot === null || input.value === snapshot;
    if (mod) {
      const letter = key.toLowerCase();
      if (letter === 'z' && (event.shiftKey || unchanged)) {
        event.preventDefault();
        restore(event.shiftKey ? 'redo' : 'undo');
        return;
      }
      if (letter === 'y') {
        event.preventDefault();
        restore('redo');
        return;
      }
      if (letter === 'd' || letter === 'r') {
        event.preventDefault();
        recordEdit();
        if (letter === 'd') fillDown();
        else fillRight();
        return;
      }
    }
    if (key === 'Escape') {
      if (snapshot !== null && input.value !== snapshot) {
        event.preventDefault();
        event.stopPropagation();
        save({ cells: setCell(cells, position, snapshot) });
        return;
      }
      if (multi) {
        event.preventDefault();
        event.stopPropagation();
        setExtent(selected);
        return;
      }
    }
    if ((key === 'Delete' || key === 'Backspace') && multi) {
      event.preventDefault();
      commit(clearRange(cells, range));
      setSnapshot('');
      return;
    }
    const collapsed = input.selectionStart === input.selectionEnd;
    const atStart = collapsed && input.selectionStart === 0;
    const atEnd = collapsed && input.selectionStart === input.value.length;
    const horizontal = (key === 'ArrowLeft' && atStart) || (key === 'ArrowRight' && atEnd);
    if (event.shiftKey && (key.startsWith('Arrow') || key === 'Home' || key === 'End')) {
      const vertical = key === 'ArrowUp' || key === 'ArrowDown';
      if (vertical || horizontal || (multi && key.startsWith('Arrow'))) {
        event.preventDefault();
        setExtent(move(extent, key as MoveKey, false, rows, columns));
        return;
      }
      return;
    }
    if (!MOVE_KEYS.has(key) && !horizontal) return;
    event.preventDefault();
    focusCell(move(position, key as MoveKey, event.shiftKey, rows, columns));
  };

  const copyable = (event: ClipboardEvent<HTMLDivElement>) => {
    const input = event.target as HTMLInputElement;
    const partial =
      input.tagName === 'INPUT' &&
      input.selectionStart !== input.selectionEnd &&
      !(input.selectionStart === 0 && input.selectionEnd === input.value.length);
    return multi || (input.dataset['cell'] !== undefined && !partial);
  };

  const onCopy = (event: ClipboardEvent<HTMLDivElement>, cut = false) => {
    if (!copyable(event)) return;
    event.preventDefault();
    const text = toTsv(readRange(cells, range));
    event.clipboardData.setData('text/plain', text);
    clip.current = { text, origin: [range.top, range.left] };
    if (cut && !disabled) {
      commit(clearRange(cells, range));
      setSnapshot('');
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLDivElement>) => {
    if (disabled || (event.target as HTMLElement).dataset['cell'] === undefined) return;
    const text = event.clipboardData.getData('text/plain');
    const ours = clip.current?.text === text ? clip.current : null;
    if (!text || (!multi && !ours && !/[\t\n]/.test(text.replace(/\r?\n$/, '')))) return;
    event.preventDefault();
    const block = fromTsv(text);
    if (block.length > MAX_ROWS || block.some((line) => line.length > MAX_COLUMNS)) {
      report(tr('tools.gridLimit', { rows: MAX_ROWS, columns: MAX_COLUMNS }));
      return;
    }
    const pasted = pasteBlock(
      cells,
      block,
      [range.top, range.left],
      ours?.origin ?? null,
      multi ? range : null,
    );
    commit(pasted.cells, pasted.rect);
    setSnapshot(pasted.cells[range.top]?.[range.left] ?? '');
  };

  const startFill = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (event.button !== 0 || disabled) return;
    event.preventDefault();
    event.stopPropagation();
    recordEdit();
    const source = range;
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    let target: Rect | null = null;
    const onMove = (move: PointerEvent) => {
      const position = cellAt(move.clientX, move.clientY);
      target = position ? fillTarget(source, position) : null;
      setFillPreview(target);
    };
    const finish = () => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', finish);
      handle.removeEventListener('pointercancel', cancel);
      setFillPreview(null);
      if (target) commit(fillRange(cells, source, target), target);
    };
    const cancel = () => {
      target = null;
      finish();
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', cancel);
  };

  const fillToData = () => {
    const neighbour = range.left > 0 ? range.left - 1 : range.right + 1;
    const end = lastFilledRow(cells, neighbour, range.bottom);
    if (end > range.bottom)
      commit(fillRange(cells, range, { ...range, bottom: end }), {
        ...range,
        bottom: end,
      });
  };

  const insertSum = () => {
    const col = columnName(column);
    const formula = row > 0 ? `=SOMA(${col}1:${col}${row})` : `=SOMA(${col}2:${col}${rows})`;
    commit(setCell(cells, selected, formula));
    focusCell(selected);
  };

  const importCsv = async ([file]: File[]) => {
    try {
      if (!file) return;
      if (file.size > 2_000_000) throw new Error(tr('tools.theCsvExceedsThe2MbLimit'));
      const text = await file.text();
      const parsed = detectDelimited(text)?.rows ?? parseDelimited(text, ',');
      const width = Math.max(1, ...parsed.map((r) => r.length));
      if (parsed.length > MAX_ROWS || width > MAX_COLUMNS)
        throw new Error(tr('tools.gridLimit', { rows: MAX_ROWS, columns: MAX_COLUMNS }));
      commit(parsed.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? '')));
    } catch (e) {
      report(e instanceof Error ? e.message : tr('tools.invalidCsv'));
    }
  };

  const handleAt = !disabled && !dragging ? range : null;

  return (
    <div className="ma-app ma-sheets">
      <AppToolbar label={tr('tools.spreadsheet')}>
        <ToolbarGroup>
          <output
            className="ma-namebox"
            aria-label={tr(multi ? 'tools.selection' : 'tools.selectedCell')}
          >
            {multi ? rectName(range) : cellName(selected)}
          </output>
          <span className="ma-fx" aria-hidden="true">
            ƒx
          </span>
          <input
            className="ma-formula"
            aria-label={tr('tools.formulaBar')}
            value={raw}
            disabled={disabled}
            spellCheck={false}
            placeholder={tr('tools.valueOrFormulaEGA1B1OrSum')}
            onFocus={() => setSnapshot(raw)}
            onBlur={recordEdit}
            onChange={(e) => save({ cells: setCell(cells, selected, e.target.value) })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                focusCell(move(selected, 'Enter', e.shiftKey, rows, columns));
              }
            }}
          />
        </ToolbarGroup>
        <ToolbarGroup end>
          <ToolbarButton
            icon={<Sigma size={15} aria-hidden="true" />}
            label={tr('tools.insertColumnSum')}
            disabled={disabled}
            onClick={insertSum}
          />
          <ToolbarButton
            icon={<ArrowDownToLine size={15} aria-hidden="true" />}
            label={tr('tools.fillDown')}
            disabled={disabled || (size.rows < 2 && range.top === 0)}
            onClick={() => {
              fillDown();
              focusCell(selected, true);
            }}
          />
          <ToolbarButton
            icon={<Eraser size={15} aria-hidden="true" />}
            label={tr(multi ? 'tools.clearSelection' : 'tools.clearCell')}
            disabled={disabled || (!multi && !raw)}
            onClick={() => commit(multi ? clearRange(cells, range) : setCell(cells, selected, ''))}
          />
          <ToolbarFileButton
            icon={<Upload size={15} aria-hidden="true" />}
            label={tr('tools.importCsv')}
            accept=".csv,.tsv,text/csv,text/tab-separated-values"
            disabled={disabled}
            onFiles={(files) => void importCsv(files)}
          />
          <ToolbarButton
            icon={<Rows3 size={15} aria-hidden="true" />}
            label={tr('tools.addRow')}
            disabled={disabled || rows >= MAX_ROWS}
            onClick={() => commit([...cells, Array.from({ length: columns }, () => '')])}
          />
          <ToolbarButton
            icon={<Minus size={14} aria-hidden="true" />}
            label={`Remover linha ${row + 1}`}
            disabled={disabled || rows <= 1}
            onClick={() => commit(removeRow(cells, row))}
          />
          <ToolbarButton
            icon={<Columns3 size={15} aria-hidden="true" />}
            label={tr('tools.addColumn')}
            disabled={disabled || columns >= MAX_COLUMNS}
            onClick={() => commit(cells.map((r) => [...r, '']))}
          />
          <ToolbarButton
            icon={<Download size={15} aria-hidden="true" />}
            label={tr('tools.export')}
            showLabel
            onClick={() => void exportDocument()}
          />
        </ToolbarGroup>
      </AppToolbar>
      <div
        className="ma-grid-scroll"
        ref={grid}
        data-dragging={dragging || fillPreview !== null || undefined}
        onCopy={(e) => onCopy(e)}
        onCut={(e) => onCopy(e, true)}
        onPaste={onPaste}
      >
        <table
          className="ma-grid"
          aria-label={tr('tools.sheet1')}
          aria-rowcount={rows}
          aria-colcount={columns}
        >
          <thead>
            <tr>
              <th className="ma-corner" aria-hidden="true" />
              {Array.from({ length: columns }, (_, c) => (
                <th
                  key={c}
                  scope="col"
                  data-active={(c >= range.left && c <= range.right) || undefined}
                >
                  <div className="ma-col-head">
                    <button
                      type="button"
                      className="ma-head-select"
                      aria-label={tr('tools.selectColumn', { column: columnName(c) })}
                      onClick={() => selectRect({ top: 0, left: c, bottom: rows - 1, right: c })}
                    >
                      {columnName(c)}
                    </button>
                    {!disabled && columns > 1 && c === column && !multi && (
                      <button
                        type="button"
                        className="ma-col-del"
                        aria-label={`Remover coluna ${columnName(c)}`}
                        title={`Remover coluna ${columnName(c)}`}
                        onClick={() => commit(removeColumn(cells, c))}
                      >
                        ×
                      </button>
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cells.map((line, r) => (
              <tr key={r}>
                <th scope="row" data-active={(r >= range.top && r <= range.bottom) || undefined}>
                  <button
                    type="button"
                    className="ma-head-select"
                    aria-label={tr('tools.selectRow', { row: r + 1 })}
                    onClick={() => selectRect({ top: r, left: 0, bottom: r, right: columns - 1 })}
                  >
                    {r + 1}
                  </button>
                </th>
                {line.map((value, c) => {
                  const key = `${r}:${c}`;
                  const result = results[r]?.[c];
                  const inside = multi && inRect(range, r, c);
                  const preview =
                    fillPreview !== null && inRect(fillPreview, r, c) && !inRect(range, r, c);
                  const edge = (inside || (r === row && c === column)) && multi;
                  return (
                    <td
                      key={c}
                      data-pos={key}
                      data-selected={(r === row && c === column) || undefined}
                      data-in-range={inside || undefined}
                      data-edge-top={(edge && r === range.top) || undefined}
                      data-edge-bottom={(edge && r === range.bottom) || undefined}
                      data-edge-left={(edge && c === range.left) || undefined}
                      data-edge-right={(edge && c === range.right) || undefined}
                      data-fill-preview={preview || undefined}
                      data-numeric={(result?.numeric && editing !== key) || undefined}
                      data-error={result?.error || undefined}
                      data-formula={value.startsWith('=') || undefined}
                      onPointerDown={(event) => {
                        if (event.button !== 0) return;
                        if (event.shiftKey) {
                          event.preventDefault();
                          setExtent([r, c]);
                          return;
                        }
                        setExtent([r, c]);
                        setDragging(true);
                      }}
                    >
                      <input
                        data-cell={key}
                        aria-label={tr('tools.cellName', { cell: `${columnName(c)}${r + 1}` })}
                        disabled={disabled}
                        spellCheck={false}
                        value={editing === key ? value : (result?.value ?? value)}
                        onFocus={() => {
                          setSelected([r, c]);
                          if (!keepExtent.current) setExtent([r, c]);
                          setEditing(key);
                          setSnapshot(value);
                        }}
                        onBlur={() => {
                          recordEdit();
                          setEditing(null);
                          setSnapshot(null);
                        }}
                        onKeyDown={(e) => onCellKey(e, [r, c])}
                        onChange={(e) => save({ cells: setCell(cells, [r, c], e.target.value) })}
                      />
                      {handleAt && r === handleAt.bottom && c === handleAt.right && (
                        <span
                          className="ma-fill-handle"
                          role="presentation"
                          title={tr('tools.fillHandle')}
                          onPointerDown={startFill}
                          onDoubleClick={fillToData}
                        />
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <AppStatusBar
        start={
          errorReason ? (
            <span className="ma-status-error">{errorReason}</span>
          ) : (
            <span className="ma-sheet-tab">
              <Sheet size={13} aria-hidden="true" /> {tr('tools.sheet1')}
            </span>
          )
        }
        end={
          selection && selection.count > 0 ? (
            <>
              <span>
                {tr('tools.selection')} {rectName(range)}
              </span>
              <span>
                {tr('tools.sum')} {formatNumber(selection.sum)}
              </span>
              <span>
                {tr('tools.average')} {formatNumber(selection.average ?? 0)}
              </span>
              <span>
                {tr('tools.count')} {selection.count}
              </span>
            </>
          ) : summary.count > 1 ? (
            <>
              <span>
                {tr('tools.column')} {columnName(column)}
              </span>
              <span>
                {tr('tools.sum')} {formatNumber(summary.sum)}
              </span>
              <span>
                {tr('tools.average')} {formatNumber(summary.average ?? 0)}
              </span>
              <span>
                {tr('tools.count')} {summary.count}
              </span>
            </>
          ) : (
            <span>{tr('tools.sheetHint')}</span>
          )
        }
      />
    </div>
  );
}
