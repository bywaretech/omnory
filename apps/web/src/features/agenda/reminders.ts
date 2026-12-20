import { type Block, type BlockId, contentTitle } from '@omnory/domain';
import { useEffect } from 'react';
import type { Actions } from '../../app/actions';
import type { AppServices } from '../../app/services';
import { tr } from '../../app/tr';
import { useUi } from '../../state/ui';

const FIRED_KEY = 'omnory.reminders.fired.v1';
const GRACE_MS = 12 * 3_600_000;
const TICK_MS = 20_000;

function readFired(): Set<string> {
  try {
    const raw = localStorage.getItem(FIRED_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(
      Array.isArray(list) ? list.filter((v) => typeof v === 'string').slice(-500) : [],
    );
  } catch {
    return new Set();
  }
}

function writeFired(fired: Set<string>) {
  try {
    localStorage.setItem(FIRED_KEY, JSON.stringify([...fired].slice(-500)));
  } catch {
    /* storage unavailable */
  }
}

function dueReminders(blocks: Iterable<Block>, now: number, fired: ReadonlySet<string>) {
  const due: Block[] = [];
  for (const block of blocks) {
    if (!block.remind || block.dueAt == null || block.deletedAt !== null) continue;
    if (block.dueAt > now || now - block.dueAt > GRACE_MS) continue;
    if (fired.has(`${block.id}:${block.dueAt}`)) continue;
    due.push(block);
  }
  return due;
}

function notify(block: Block, services: AppServices, open: (id: BlockId) => void) {
  const title = contentTitle(block.content).slice(0, 120) || tr(`kinds.${block.content.kind}`);
  useUi.getState().toast({
    message: `${tr('daily.due.reminderTitle')}: ${title}`,
    tone: 'info',
    duration: 15_000,
    action: { label: tr('timeline.open'), run: () => open(block.id) },
  });
  if (document.visibilityState === 'visible' && document.hasFocus()) return;
  void services.platform.notify(tr('daily.due.reminderTitle'), title);
}

export function useReminders(services: AppServices, actions: Actions) {
  useEffect(() => {
    const fired = readFired();
    const open = (id: BlockId) => {
      useUi.getState().setView('canvas');
      actions.reveal(id);
    };
    const tick = () => {
      if (services.isClosed) return;
      const pending = dueReminders(services.store.getState().blocks.values(), Date.now(), fired);
      if (pending.length === 0) return;
      for (const block of pending) {
        fired.add(`${block.id}:${block.dueAt}`);
        notify(block, services, open);
      }
      writeFired(fired);
    };
    tick();
    const timer = setInterval(tick, TICK_MS);
    const onVisible = () => document.visibilityState === 'visible' && tick();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [services, actions]);
}
