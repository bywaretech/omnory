import { afterEach, describe, expect, it, vi } from 'vitest';
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { latestPerFrame } from './inbox';
import { paintAwareness } from './paint';

const caret = (head: number) => ({
  client: 7,
  name: 'Bruna',
  color: '#1971c2',
  anchor: { at: head },
  head: { at: head },
});

afterEach(() => vi.useRealTimers());

describe('presence traffic', () => {
  it('redraws remote carets only when one of them changes', () => {
    vi.useFakeTimers();
    const awareness = new Awareness(new Y.Doc());
    const painted = new Set<number>();
    const changes = vi.fn();
    awareness.on('change', changes);

    for (let i = 0; i < 50; i++) paintAwareness(awareness, [caret(1)], painted);
    expect(changes).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(20_000);
    paintAwareness(awareness, [caret(1)], painted);
    expect(awareness.meta.get(7)?.lastUpdated).toBe(Date.now());

    paintAwareness(awareness, [caret(2)], painted);
    paintAwareness(awareness, [], painted);
    expect(changes).toHaveBeenCalledTimes(3);
    expect(awareness.states.has(7)).toBe(false);
    awareness.destroy();
  });

  it('applies the first message at once and then only the latest of each frame', () => {
    vi.useFakeTimers();
    const applied: [string, number][][] = [];
    const inbox = latestPerFrame<number>((latest) => applied.push([...latest]));

    inbox.push('a', 1);
    expect(applied).toEqual([[['a', 1]]]);
    inbox.push('a', 2);
    inbox.push('b', 1);
    inbox.push('a', 3);
    expect(applied).toHaveLength(1);
    vi.advanceTimersByTime(16);
    expect(applied[1]).toEqual([
      ['a', 3],
      ['b', 1],
    ]);

    vi.advanceTimersByTime(16);
    inbox.push('a', 4);
    inbox.push('a', 5);
    inbox.clear();
    vi.advanceTimersByTime(100);
    expect(applied.at(-1)).toEqual([['a', 4]]);
  });
});
