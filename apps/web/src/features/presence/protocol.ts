import type { Caret, DragRect, Field, ItemView, LocalPresence, Pin, Point, View } from './local';

const MAX_IDS = 60;
const MAX_ID = 64;

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e9;
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const id = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_ID;

const point = (value: unknown): Point | null =>
  record(value) && finite(value['x']) && finite(value['y'])
    ? { x: value['x'], y: value['y'] }
    : null;

const view = (value: unknown): View | null => {
  const center = point(value);
  const zoom = record(value) ? value['zoom'] : null;
  return center && finite(zoom) && zoom > 0 && zoom <= 16 ? { ...center, zoom } : null;
};

const rect = (value: unknown): DragRect | null => {
  if (!record(value) || !id(value['id'])) return null;
  const { x, y, w, h } = value;
  return finite(x) && finite(y) && finite(w) && finite(h) ? { id: value['id'], x, y, w, h } : null;
};

const caret = (value: unknown): Caret | null =>
  record(value) && id(value['block']) && record(value['anchor']) && record(value['head'])
    ? { block: value['block'], anchor: value['anchor'], head: value['head'] }
    : null;

const offset = (value: unknown): number | null =>
  finite(value) && Number.isInteger(value) && value >= 0 && value <= 100_000 ? value : null;

const field = (value: unknown): Field | null =>
  record(value) && id(value['block']) && id(value['key'])
    ? {
        block: value['block'],
        key: value['key'],
        at: offset(value['at']),
        end: offset(value['end']),
      }
    : null;

const VIEWS: readonly ItemView[] = ['list', 'gallery', 'timeline'];

const pin = (value: unknown): Pin | null => {
  const at = point(value);
  if (!at || !record(value) || !id(value['block'])) return null;
  const view = VIEWS.find((name) => name === value['view']);
  const inside = at.x >= 0 && at.x <= 1 && at.y >= 0 && at.y <= 1;
  return view && inside ? { view, block: value['block'], ...at } : null;
};

export function readPresence(value: unknown): LocalPresence | null {
  if (!record(value)) return null;
  const drag = Array.isArray(value['drag'])
    ? value['drag']
        .slice(0, MAX_IDS)
        .map(rect)
        .filter((item): item is DragRect => item !== null)
    : null;
  return {
    cursor: point(value['cursor']),
    view: view(value['view']),
    selection: Array.isArray(value['selection'])
      ? value['selection'].slice(0, MAX_IDS).filter(id)
      : [],
    editing: id(value['editing']) ? value['editing'] : null,
    drag: drag?.length ? drag : null,
    caret: caret(value['caret']),
    field: field(value['field']),
    pin: pin(value['pin']),
  };
}
