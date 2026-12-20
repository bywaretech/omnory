import { uuidv7 } from '@omnory/domain';
import { markdownToRich } from '@omnory/transform';
import type { Actions } from '../../app/actions';
import type { AppServices } from '../../app/services';
import { tr } from '../../app/tr';
import { useI18nStore, messages } from '../../i18n';
import { cameraStore } from '../../state/camera';
import { useUi } from '../../state/ui';

export function createExample(services: AppServices, actions: Actions) {
  const m = messages(useI18nStore.getState().locale).example;
  const c = actions.viewportCenter();
  const ids = services.commands.createMany(
    [
      { content: { kind: 'text', doc: markdownToRich(tr('example.welcome')) }, w: 380 },
      {
        content: {
          kind: 'checklist',
          title: tr('example.checklistTitle'),
          items: m.items.map((text, i) => ({ id: uuidv7(), text, done: i === 0 })),
        },
        w: 300,
      },
      {
        content: {
          kind: 'code',
          language: 'javascript',
          source: tr('example.code'),
          lineNumbers: false,
          filename: null,
        },
        w: 440,
      },
      {
        content: {
          kind: 'link',
          url: 'https://www.inkandswitch.com/essay/local-first/',
          title: tr('example.linkTitle'),
          note: tr('example.linkNote'),
        },
        w: 320,
      },
    ],
    { anchor: c },
    'example',
  );
  const [welcome, checklist, code, link] = ids as [never, never, never, never];
  const size = (id: never) => services.store.getState().placements.get(id)!;
  const gap = 40;
  const left = Math.round(c.x - 420);
  const top = Math.round(c.y - 240);
  const welcomeBox = size(welcome);
  const checklistBox = size(checklist);
  const column = left + Math.max(welcomeBox.w, size(code).w) + gap;
  services.commands.movePlacements(
    new Map([
      [welcome, { x: left, y: top }],
      [checklist, { x: column, y: top }],
      [code, { x: left, y: top + welcomeBox.h + gap }],
      [link, { x: column, y: top + checklistBox.h + gap }],
    ]),
    undefined,
    'example',
  );
  services.commands.connect(welcome, checklist);
  void services.updateSettings({ exampleIds: ids });
  useUi.getState().clearSelection();
  useUi.getState().toast({ message: tr('toast.exampleAdded'), tone: 'success' });
  requestAnimationFrame(() =>
    cameraStore.fit({ x: c.x - 420, y: c.y - 240, w: 840, h: 520 }, { record: false, maxZoom: 1 }),
  );
}

export function removeExample(services: AppServices) {
  const ids = services.settings.exampleIds.filter(
    (id) => services.store.getState().blocks.get(id)?.deletedAt === null,
  );
  services.commands.trash(ids);
  void services.updateSettings({ exampleIds: [] });
}
