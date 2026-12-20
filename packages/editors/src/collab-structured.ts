import type { ChecklistContent, ChecklistItem, TableContent } from '@omnory/domain';
import * as Y from 'yjs';

const MAX_ITEMS = 1_000;
const MAX_CELLS = 4_000;
const TITLE = 'title';
const ITEMS = 'items';
const ROWS = 'rows';

export function replaceText(text: Y.Text, next: string): void {
  const current = text.toString();
  if (current === next) return;
  const limit = Math.min(current.length, next.length);
  let start = 0;
  while (start < limit && current[start] === next[start]) start++;
  let end = 0;
  while (end < limit - start && current[current.length - 1 - end] === next[next.length - 1 - end])
    end++;
  const splitsPair = (value: string, at: number) => {
    const code = value.charCodeAt(at - 1);
    return code >= 0xd800 && code <= 0xdbff;
  };
  if (start > 0 && splitsPair(current, start)) start--;
  if (end > 0 && splitsPair(current, current.length - end)) end--;
  const remove = current.length - start - end;
  if (remove > 0) text.delete(start, remove);
  const insert = next.slice(start, next.length - end);
  if (insert) text.insert(start, insert);
}

function kept(current: readonly string[], next: readonly string[]): [number, number][] {
  const table = Array.from({ length: current.length + 1 }, () => new Uint16Array(next.length + 1));
  for (let i = current.length - 1; i >= 0; i--)
    for (let j = next.length - 1; j >= 0; j--)
      table[i]![j] =
        current[i] === next[j]
          ? table[i + 1]![j + 1]! + 1
          : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < current.length && j < next.length;) {
    if (current[i] === next[j]) pairs.push([i++, j++]);
    else if (table[i + 1]![j]! >= table[i]![j + 1]!) i++;
    else j++;
  }
  return pairs;
}

function reconcile<T, V>(
  array: Y.Array<T>,
  next: readonly V[],
  keys: { current: (item: T) => string; next: (value: V) => string },
  update: (item: T, value: V) => void,
  create: (value: V) => T,
): void {
  const current = array.toArray();
  if (current.length === next.length) {
    next.forEach((value, i) => update(current[i]!, value));
    return;
  }
  const anchors = kept(current.map(keys.current), next.map(keys.next));
  anchors.push([current.length, next.length]);
  let at = 0;
  let i = 0;
  let j = 0;
  for (const [anchorOld, anchorNew] of anchors) {
    const paired = Math.min(anchorOld - i, anchorNew - j);
    for (let n = 0; n < paired; n++) update(current[i + n]!, next[j + n]!);
    at += paired;
    const extraOld = anchorOld - i - paired;
    if (extraOld > 0) array.delete(at, extraOld);
    const added = next.slice(j + paired, anchorNew);
    if (added.length) array.insert(at, added.map(create));
    at += added.length;
    if (anchorOld < current.length) at += 1;
    i = anchorOld + 1;
    j = anchorNew + 1;
  }
}

const newText = (value: string) => {
  const text = new Y.Text();
  if (value) text.insert(0, value);
  return text;
};

function padded(rows: readonly (readonly string[])[]): string[][] {
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  return rows.map((row) => [...row, ...Array<string>(width - row.length).fill('')]);
}

export function fitsChecklist(content: ChecklistContent): boolean {
  return (
    content.items.length <= MAX_ITEMS &&
    new Set(content.items.map((item) => item.id)).size === content.items.length
  );
}

export function fitsTable(content: TableContent): boolean {
  return content.rows.reduce((cells, row) => cells + Math.max(1, row.length), 0) <= MAX_CELLS;
}

export const checklistPrint = ({ title, items }: ChecklistContent) =>
  JSON.stringify([title, items.map((item) => [item.id, item.text, item.done])]);

export const tablePrint = ({ rows }: TableContent) => JSON.stringify(padded(rows));

type ItemMap = Y.Map<unknown>;

function itemMap(item: ChecklistItem): ItemMap {
  return new Y.Map<unknown>([
    ['id', item.id],
    ['text', newText(item.text)],
    ['done', item.done],
  ]);
}

export function writeChecklist(doc: Y.Doc, content: ChecklistContent): void {
  replaceText(doc.getText(TITLE), content.title);
  const array = doc.getArray<ItemMap>(ITEMS);
  const wanted = new Set(content.items.map((item) => item.id));
  const seen = new Set<string>();
  const stale: number[] = [];
  array.forEach((map, index) => {
    const id = map.get('id') as string;
    if (!wanted.has(id) || seen.has(id)) stale.push(index);
    seen.add(id);
  });
  for (const index of stale.reverse()) array.delete(index, 1);
  content.items.forEach((item, index) => {
    const here = index < array.length ? array.get(index) : null;
    if (here?.get('id') === item.id) {
      replaceText(here.get('text') as Y.Text, item.text);
      if (here.get('done') !== item.done) here.set('done', item.done);
      return;
    }
    const moved = array.toArray().findIndex((map) => map.get('id') === item.id);
    if (moved >= 0) array.delete(moved, 1);
    array.insert(index, [itemMap(item)]);
  });
}

export function readChecklist(doc: Y.Doc, content: ChecklistContent): ChecklistContent {
  const seen = new Set<string>();
  const items: ChecklistItem[] = [];
  for (const map of doc.getArray<ItemMap>(ITEMS)) {
    const id = map.get('id') as string;
    if (seen.has(id)) continue;
    seen.add(id);
    items.push({ id, text: String(map.get('text')), done: map.get('done') === true });
  }
  return { ...content, title: doc.getText(TITLE).toString(), items };
}

type Row = Y.Array<Y.Text>;

export function writeTable(doc: Y.Doc, content: TableContent): void {
  const rows = padded(content.rows);
  const width = rows[0]?.length ?? 0;
  const text = (row: Row) =>
    JSON.stringify(
      padded([row.toArray().map(String), Array<string>(width).fill('')])[0]!.slice(0, width),
    );
  reconcile<Row, string[]>(
    doc.getArray<Row>(ROWS),
    rows,
    { current: text, next: (row) => JSON.stringify(row) },
    (row, cells) =>
      reconcile<Y.Text, string>(
        row,
        cells,
        { current: String, next: (cell) => cell },
        replaceText,
        newText,
      ),
    (cells) => Y.Array.from(cells.map(newText)),
  );
}

export function readTable(doc: Y.Doc, content: TableContent): TableContent {
  const rows = doc
    .getArray<Row>(ROWS)
    .toArray()
    .map((row) => row.toArray().map(String));
  return { ...content, rows: padded(rows) };
}
