import type { DocumentState } from '@omnory/application';
import { type Block, docFromPlainText } from '@omnory/domain';
import type { Actions } from '../../app/actions';
import { tr } from '../../app/tr';
import { useUi } from '../../state/ui';
import { blockTags } from '../tags/facets';
import type { OnboardingEvent } from './store';

type TaskId =
  | 'write'
  | 'paste'
  | 'tag'
  | 'link'
  | 'section'
  | 'search'
  | 'capture'
  | 'due'
  | 'organize'
  | 'views';

export interface TaskContext {
  state: DocumentState;
  events: readonly OnboardingEvent[];
  examples: ReadonlySet<string>;
}

interface TaskSpec {
  id: TaskId;
  shortcut?: string;
  done: (ctx: TaskContext) => boolean;
  run: (actions: Actions) => void;
}

function userBlocks(ctx: TaskContext): Block[] {
  return [...ctx.state.blocks.values()].filter(
    (b) => b.deletedAt === null && !ctx.examples.has(b.id),
  );
}

const ui = () => useUi.getState();

export const TASKS: readonly TaskSpec[] = [
  {
    id: 'write',
    shortcut: 't',
    done: (ctx) => userBlocks(ctx).some((b) => b.content.kind === 'text'),
    run: (actions) => actions.insert('text'),
  },
  {
    id: 'paste',
    shortcut: 'mod+v',
    done: (ctx) => userBlocks(ctx).some((b) => ['image', 'file', 'link'].includes(b.content.kind)),
    run: () => document.getElementById('omnory-file-input')?.click(),
  },
  {
    id: 'tag',
    done: (ctx) => userBlocks(ctx).some((b) => blockTags(b).length > 0),
    run: (actions) =>
      actions.create(
        { kind: 'text', doc: docFromPlainText(tr('daily.onboarding.checklist.sampleTag')) },
        undefined,
        { centered: true },
      ),
  },
  {
    id: 'link',
    shortcut: '[[',
    done: (ctx) =>
      userBlocks(ctx).some((b) => (b.references?.length ?? 0) > 0) ||
      [...ctx.state.connectors.values()].some(
        (c) => !ctx.examples.has(c.from) && !ctx.examples.has(c.to),
      ),
    run: (actions) => actions.insert('text'),
  },
  {
    id: 'section',
    shortcut: 's',
    done: (ctx) => userBlocks(ctx).some((b) => b.content.kind === 'frame'),
    run: (actions) =>
      actions.selectedIds().length > 0 ? actions.frameSelection() : actions.createFrame(),
  },
  {
    id: 'search',
    shortcut: 'mod+k',
    done: (ctx) => ctx.events.includes('search'),
    run: () => ui().openDialog({ type: 'search' }),
  },
  {
    id: 'capture',
    shortcut: 'mod+shift+n',
    done: (ctx) => ctx.events.includes('capture'),
    run: () => ui().openDialog({ type: 'capture' }),
  },
  {
    id: 'due',
    shortcut: 'mod+shift+d',
    done: (ctx) => userBlocks(ctx).some((b) => b.dueAt != null),
    run: (actions) => {
      const ids = actions.selectedIds().filter((id) => {
        const kind = actions.blockKind(id);
        return kind !== null && kind !== 'frame';
      });
      if (ids.length > 0) ui().openDialog({ type: 'due', ids });
      else ui().setView('timeline');
    },
  },
  {
    id: 'organize',
    done: (ctx) =>
      ctx.events.includes('organize') ||
      userBlocks(ctx).some((b) => b.content.kind === 'frame' && b.content.auto === true),
    run: () => ui().openDialog({ type: 'organizer' }),
  },
  {
    id: 'views',
    shortcut: 'g',
    done: (ctx) => ctx.events.includes('views'),
    run: () => ui().setView('graph'),
  },
];
