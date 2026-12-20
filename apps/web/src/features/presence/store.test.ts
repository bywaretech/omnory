import { describe, expect, it } from 'vitest';
import { readPresence } from './protocol';
import { LANDING_MS, type Peer, people, trackMoving } from './store';

const peer = (id: string, patch: Partial<Peer> = {}): Peer => ({
  id,
  role: 'editor',
  user: null,
  name: id,
  avatar: null,
  color: '#000',
  cursor: null,
  view: null,
  selection: [],
  editing: null,
  drag: null,
  caret: null,
  field: null,
  pin: null,
  ...patch,
});

const rect = { id: 'card', x: 10, y: 20, w: 100, h: 50 };

describe('presence', () => {
  it('keeps a dropped card in place briefly, until the saved position arrives', () => {
    const dragging = new Map([['a', peer('a', { drag: [rect] })]]);
    const moving = trackMoving(new Map(), dragging, 0);
    expect(moving.get('card')).toMatchObject({ rect, dropped: null });
    const idle = new Map([['a', peer('a')]]);
    const landing = trackMoving(moving, idle, 100);
    expect(landing.get('card')?.dropped).toBe(100);
    expect(trackMoving(landing, idle, 200)).toBe(landing);
    expect(trackMoving(landing, idle, 100 + LANDING_MS).size).toBe(0);
    expect(trackMoving(moving, new Map(), 100).size).toBe(0);
  });

  it('shows one face per account even with several tabs', () => {
    const grouped = people(
      new Map([
        ['1', peer('1', { user: 'ana' })],
        ['2', peer('2', { user: 'ana', editing: 'card' })],
        ['3', peer('3')],
      ]),
    );
    expect(grouped).toHaveLength(2);
    expect(grouped[0]!.peer.id).toBe('2');
  });

  it('drops hostile or malformed presence fields', () => {
    expect(readPresence('x')).toBeNull();
    const state = readPresence({
      cursor: { x: Number.POSITIVE_INFINITY, y: 0 },
      view: { x: 1, y: 2, zoom: -3 },
      selection: [...Array(500).fill('id'), 7],
      editing: 'x'.repeat(500),
      drag: [{ id: 'a', x: 1 }],
      caret: { block: 'a', anchor: 'nope', head: {} },
      field: { block: 'a', key: 'x'.repeat(500) },
      pin: { view: 'canvas', block: 'a', x: 0, y: 0 },
    });
    expect(state).toEqual({
      cursor: null,
      view: null,
      selection: Array(60).fill('id'),
      editing: null,
      drag: null,
      caret: null,
      field: null,
      pin: null,
    });
    expect(readPresence({ field: { block: 'a', key: 'title', at: -1, end: 1.5 } })?.field).toEqual({
      block: 'a',
      key: 'title',
      at: null,
      end: null,
    });
    expect(readPresence({ pin: { view: 'list', block: 'a', x: 9, y: 0 } })?.pin).toBeNull();
  });
});
