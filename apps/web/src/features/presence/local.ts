export interface Point {
  x: number;
  y: number;
}

export interface DragRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface View extends Point {
  zoom: number;
}

export interface Caret {
  block: string;
  anchor: unknown;
  head: unknown;
}

export interface Field {
  block: string;
  key: string;
  at: number | null;
  end: number | null;
}

export type ItemView = 'list' | 'gallery' | 'timeline';

export interface Pin extends Point {
  view: ItemView;
  block: string;
}

export interface LocalPresence {
  cursor: Point | null;
  view: View | null;
  selection: string[];
  editing: string | null;
  drag: DragRect[] | null;
  caret: Caret | null;
  field: Field | null;
  pin: Pin | null;
}

const empty = (): LocalPresence => ({
  cursor: null,
  view: null,
  selection: [],
  editing: null,
  drag: null,
  caret: null,
  field: null,
  pin: null,
});

let state = empty();
const listeners = new Set<() => void>();

export const localPresence = {
  get: () => state,
  set(patch: Partial<LocalPresence>): void {
    const changed = (Object.keys(patch) as (keyof LocalPresence)[]).some(
      (key) => patch[key] !== state[key],
    );
    if (!changed) return;
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  },
  reset(): void {
    state = empty();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
