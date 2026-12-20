import { Dialog, Kbd } from '@omnory/ui';
import { type MessageKey, useT } from '../../i18n';
import { useUi } from '../../state/ui';

const GROUPS: { title: MessageKey; items: [string, MessageKey][] }[] = [
  {
    title: 'shortcuts.groups.general',
    items: [
      ['mod+k', 'shortcuts.search'],
      ['mod+shift+k', 'shortcuts.commands'],
      ['mod+z', 'shortcuts.undo'],
      ['mod+shift+z', 'shortcuts.redo'],
      ['mod+s', 'shortcuts.checkpoint'],
      ['mod+shift+e', 'shortcuts.export'],
      ['mod+shift+n', 'daily.shortcuts.capture'],
      ['mod+f', 'daily.shortcuts.find'],
      ['mod+i', 'shortcuts.inspector'],
      ['mod+\\', 'shortcuts.focus'],
      ['mod+shift+l', 'shortcuts.lock'],
      ['shift+?', 'shortcuts.help'],
    ],
  },
  {
    title: 'shortcuts.groups.canvas',
    items: [
      ['mod+0', 'shortcuts.fitAll'],
      ['f', 'shortcuts.fitSelection'],
      ['mod+1', 'shortcuts.zoom100'],
      ['mod+=', 'shortcuts.zoomIn'],
      ['mod+-', 'shortcuts.zoomOut'],
      ['mod+[', 'shortcuts.back'],
      ['space', 'shortcuts.pan'],
      ['v', 'shortcuts.tools'],
      ['s', 'daily.shortcuts.section'],
      ['g', 'daily.shortcuts.graph'],
    ],
  },
  {
    title: 'shortcuts.groups.blocks',
    items: [
      ['t', 'shortcuts.newText'],
      ['c', 'shortcuts.newCode'],
      ['l', 'shortcuts.newChecklist'],
      ['enter', 'shortcuts.edit'],
      ['escape', 'shortcuts.exit'],
      ['arrowright', 'shortcuts.nudge'],
      ['mod+d', 'shortcuts.duplicate'],
      ['backspace', 'shortcuts.trash'],
      ['mod+a', 'shortcuts.selectAll'],
      ['mod+g', 'shortcuts.group'],
      ['tab', 'shortcuts.cycle'],
      ['mod+shift+u', 'daily.shortcuts.pin'],
      ['mod+shift+d', 'daily.shortcuts.due'],
      ['[[', 'daily.shortcuts.wiki'],
    ],
  },
];

export default function ShortcutsDialog() {
  const t = useT();
  return (
    <Dialog
      open
      onClose={() => useUi.getState().closeDialog()}
      title={t('shortcuts.title')}
      description={t('shortcuts.doubleClick')}
      size="lg"
    >
      <div className="ui-dialog-body shortcuts-grid">
        {GROUPS.map((group) => (
          <section key={group.title}>
            <h3>{t(group.title)}</h3>
            <dl>
              {group.items.map(([keys, label]) => (
                <div key={keys} className="shortcut-row">
                  <dt>{t(label)}</dt>
                  <dd>
                    <Kbd shortcut={keys} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
