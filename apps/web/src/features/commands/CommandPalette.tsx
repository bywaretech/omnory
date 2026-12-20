import { normalizeText } from '@omnory/search';
import { Dialog, Kbd } from '@omnory/ui';
import {
  Archive,
  Bookmark,
  CalendarClock,
  CheckSquare,
  Crown,
  Code2,
  Download,
  Focus,
  GraduationCap,
  Frame,
  Keyboard,
  LayoutDashboard,
  LayoutGrid,
  LayoutTemplate,
  Link2,
  List,
  Lock,
  Maximize,
  Mic,
  Moon,
  Network,
  Paperclip,
  Pin,
  Save,
  Search,
  Settings,
  Sparkles,
  Square,
  Sun,
  Table2,
  Trash2,
  Type,
  Undo2,
  Zap,
} from 'lucide-react';
import { type ReactNode, useId, useMemo, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { appControls } from '../../app/controls';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';
import { cameraStore } from '../../state/camera';
import { usePrefs } from '../../state/prefs';
import { useUi } from '../../state/ui';
import { createExample } from '../canvas/example';
import { runSmartAutoOrganize } from '../organizer/auto-organize';
import { useOnboarding } from '../onboarding/store';

interface Command {
  id: string;
  section: 'create' | 'navigate' | 'view' | 'edit' | 'data' | 'app';
  label: string;
  icon: ReactNode;
  shortcut?: string;
  run: () => void;
}

function score(label: string, query: string): number {
  if (!query) return 1;
  const text = normalizeText(label);
  const q = normalizeText(query);
  if (text.startsWith(q)) return 3;
  if (text.includes(q)) return 2;
  let i = 0;
  for (const char of text) if (char === q[i]) i++;
  return i === q.length ? 1 : 0;
}

export default function CommandPalette() {
  const t = useT();
  const services = useServices();
  const actions = useActions();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const id = useId();
  const ui = useUi.getState();
  const close = () => ui.closeDialog();
  const s = 15;

  const commands = useMemo<Command[]>(() => {
    const later = (fn: () => void) => () => {
      close();
      requestAnimationFrame(fn);
    };
    const list: Command[] = [
      {
        id: 'auto-organize',
        section: 'view',
        label: t('organizer.autoCommand'),
        icon: <Sparkles size={s} />,
        run: later(() => runSmartAutoOrganize(services)),
      },
      {
        id: 'organizer',
        section: 'view',
        label: t('organizer.command'),
        icon: <LayoutDashboard size={s} />,
        run: () => ui.openDialog({ type: 'organizer' }),
      },
      {
        id: 'capture',
        section: 'create',
        label: t('daily.capture.title'),
        icon: <Zap size={s} />,
        shortcut: 'mod+shift+n',
        run: () => ui.openDialog({ type: 'capture' }),
      },
      {
        id: 'frame',
        section: 'create',
        label: t('daily.frame.create'),
        icon: <Frame size={s} />,
        shortcut: 's',
        run: later(() => actions.createFrame()),
      },
      {
        id: 'templates',
        section: 'create',
        label: t('daily.templates.title'),
        icon: <LayoutTemplate size={s} />,
        run: () => ui.openDialog({ type: 'templates' }),
      },
      {
        id: 'voice',
        section: 'create',
        label: t('daily.recorder.start'),
        icon: <Mic size={s} />,
        run: later(() => window.dispatchEvent(new CustomEvent('omnory:record-voice'))),
      },
      {
        id: 'text',
        section: 'create',
        label: t('dock.text'),
        icon: <Type size={s} />,
        shortcut: 't',
        run: later(() => actions.insert('text')),
      },
      {
        id: 'code',
        section: 'create',
        label: t('dock.code'),
        icon: <Code2 size={s} />,
        shortcut: 'c',
        run: later(() => actions.insert('code')),
      },
      {
        id: 'checklist',
        section: 'create',
        label: t('dock.checklist'),
        icon: <CheckSquare size={s} />,
        shortcut: 'l',
        run: later(() => actions.insert('checklist')),
      },
      {
        id: 'table',
        section: 'create',
        label: t('dock.table'),
        icon: <Table2 size={s} />,
        run: later(() => actions.insert('table')),
      },
      {
        id: 'link',
        section: 'create',
        label: t('dock.link'),
        icon: <Link2 size={s} />,
        run: later(() => actions.insert('link')),
      },
      {
        id: 'file',
        section: 'create',
        label: t('dock.file'),
        icon: <Paperclip size={s} />,
        shortcut: 'mod+o',
        run: later(() => document.getElementById('omnory-file-input')?.click()),
      },
      {
        id: 'example',
        section: 'create',
        label: t('canvas.example'),
        icon: <Sparkles size={s} />,
        run: later(() => createExample(services, actions)),
      },
      {
        id: 'search',
        section: 'navigate',
        label: t('search.title'),
        icon: <Search size={s} />,
        shortcut: 'mod+k',
        run: () => ui.openDialog({ type: 'search' }),
      },
      {
        id: 'fit',
        section: 'navigate',
        label: t('zoom.fit'),
        icon: <Maximize size={s} />,
        shortcut: 'mod+0',
        run: later(actions.fitAll),
      },
      {
        id: 'fitSel',
        section: 'navigate',
        label: t('zoom.fitSelection'),
        icon: <Maximize size={s} />,
        shortcut: 'f',
        run: later(actions.fitSelection),
      },
      {
        id: 'back',
        section: 'navigate',
        label: t('zoom.back'),
        icon: <Undo2 size={s} />,
        shortcut: 'mod+[',
        run: later(() => cameraStore.back()),
      },
      {
        id: 'home',
        section: 'navigate',
        label: t('zoom.home'),
        icon: <Square size={s} />,
        run: later(() =>
          cameraStore.travel({
            x: -cameraStore.viewport.w / 2,
            y: -cameraStore.viewport.h / 2,
            zoom: 1,
          }),
        ),
      },
      {
        id: 'bookmark',
        section: 'navigate',
        label: t('zoom.bookmark'),
        icon: <Bookmark size={s} />,
        run: later(actions.saveBookmark),
      },
      ...services.settings.bookmarks.map((b) => ({
        id: `bm-${b.id}`,
        section: 'navigate' as const,
        label: b.name,
        icon: <Bookmark size={s} />,
        run: later(() => cameraStore.travel(b.camera)),
      })),
      {
        id: 'canvas',
        section: 'view',
        label: t('topbar.canvas'),
        icon: <Square size={s} />,
        run: later(() => ui.setView('canvas')),
      },
      {
        id: 'list',
        section: 'view',
        label: t('topbar.list'),
        icon: <List size={s} />,
        run: later(() => ui.setView('list')),
      },
      {
        id: 'gallery',
        section: 'view',
        label: t('topbar.gallery'),
        icon: <LayoutGrid size={s} />,
        run: later(() => ui.setView('gallery')),
      },
      {
        id: 'agenda',
        section: 'view',
        label: t('daily.agenda.tab'),
        icon: <CalendarClock size={s} />,
        run: later(() => ui.setView('timeline')),
      },
      {
        id: 'graph',
        section: 'view',
        label: t('daily.graph.title'),
        icon: <Network size={s} />,
        shortcut: 'g',
        run: later(() => ui.setView('graph')),
      },
      {
        id: 'pinned',
        section: 'view',
        label: t('daily.pin.pinned'),
        icon: <Pin size={s} />,
        run: later(() => {
          ui.setFacets({ pinnedOnly: true });
          ui.setView('list');
        }),
      },
      {
        id: 'trash',
        section: 'view',
        label: t('topbar.trash'),
        icon: <Trash2 size={s} />,
        run: later(() => {
          ui.setListFilter({ trash: true, kind: null });
          ui.setView('list');
        }),
      },
      {
        id: 'focus',
        section: 'view',
        label: t('topbar.focusMode'),
        icon: <Focus size={s} />,
        shortcut: 'mod+\\',
        run: later(() => ui.setFocusMode(!useUi.getState().focusMode)),
      },
      {
        id: 'dark',
        section: 'view',
        label: `${t('settings.theme')}: ${t('settings.themes.dark')}`,
        icon: <Moon size={s} />,
        run: later(() => usePrefs.getState().set({ theme: 'dark' })),
      },
      {
        id: 'light',
        section: 'view',
        label: `${t('settings.theme')}: ${t('settings.themes.light')}`,
        icon: <Sun size={s} />,
        run: later(() => usePrefs.getState().set({ theme: 'light' })),
      },
      {
        id: 'undo',
        section: 'edit',
        label: t('common.undo'),
        icon: <Undo2 size={s} />,
        shortcut: 'mod+z',
        run: later(actions.undo),
      },
      {
        id: 'selectAll',
        section: 'edit',
        label: t('menu.selectAll'),
        icon: <Square size={s} />,
        shortcut: 'mod+a',
        run: later(actions.selectAll),
      },
      {
        id: 'export',
        section: 'data',
        label: t('topbar.export'),
        icon: <Download size={s} />,
        shortcut: 'mod+shift+e',
        run: () => ui.openDialog({ type: 'export', ids: actions.selectedIds() }),
      },
      {
        id: 'checkpoint',
        section: 'data',
        label: t('shortcuts.checkpoint'),
        icon: <Save size={s} />,
        shortcut: 'mod+s',
        run: later(() => void actions.checkpoint()),
      },
      {
        id: 'backup',
        section: 'data',
        label: t('settings.createBackup'),
        icon: <Archive size={s} />,
        run: () => ui.openDialog({ type: 'backup' }),
      },
      {
        id: 'restore',
        section: 'data',
        label: t('settings.restoreBackup'),
        icon: <Archive size={s} />,
        run: () => ui.openDialog({ type: 'restore' }),
      },
      {
        id: 'settings',
        section: 'app',
        label: t('topbar.settings'),
        icon: <Settings size={s} />,
        shortcut: 'mod+,',
        run: () => ui.openDialog({ type: 'settings', tab: 'general' }),
      },
      {
        id: 'plans',
        section: 'app',
        label: t('plans.open'),
        icon: <Crown size={s} />,
        run: () => ui.openDialog({ type: 'plans' }),
      },
      {
        id: 'tour',
        section: 'app',
        label: t('daily.onboarding.replay'),
        icon: <Sparkles size={s} />,
        run: later(() => useOnboarding.getState().start()),
      },
      {
        id: 'getting-started',
        section: 'app',
        label: t('daily.onboarding.checklistOpen'),
        icon: <GraduationCap size={s} />,
        run: later(() => useOnboarding.getState().showChecklist()),
      },
      {
        id: 'shortcuts',
        section: 'app',
        label: t('topbar.shortcuts'),
        icon: <Keyboard size={s} />,
        shortcut: 'shift+?',
        run: () => ui.openDialog({ type: 'shortcuts' }),
      },
      services.mode.protected
        ? {
            id: 'lockNow',
            section: 'app',
            label: t('topbar.lockVault'),
            icon: <Lock size={s} />,
            shortcut: 'mod+shift+l',
            run: later(() => appControls.lock()),
          }
        : {
            id: 'protect',
            section: 'app',
            label: t('settings.enable'),
            icon: <Lock size={s} />,
            run: () => ui.openDialog({ type: 'protect', mode: 'enable' }),
          },
    ];
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, services, actions]);

  const filtered = commands
    .map((command) => ({
      command,
      score: score(`${command.label} ${t(`palette.sections.${command.section}`)}`, query),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => (query ? b.score - a.score : 0))
    .map((entry) => entry.command);
  const current = filtered[Math.min(active, filtered.length - 1)];

  return (
    <Dialog
      open
      onClose={close}
      size="md"
      placement="top"
      className="palette-dialog"
      labelledBy={`${id}-label`}
    >
      <div className="search-input-row">
        <span id={`${id}-label`} className="sr-only">
          {t('palette.title')}
        </span>
        <input
          autoFocus
          className="search-input"
          role="combobox"
          aria-expanded="true"
          aria-controls={id}
          aria-activedescendant={current ? `${id}-${current.id}` : undefined}
          placeholder={t('palette.placeholder')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(filtered.length - 1, a + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === 'Enter' && current) {
              e.preventDefault();
              current.run();
            }
          }}
        />
      </div>
      <div className="palette-list" id={id} role="listbox" aria-label={t('palette.title')}>
        {filtered.length === 0 && <div className="search-empty">{t('palette.empty')}</div>}
        {filtered.map((command, i) => {
          const header = !query && (i === 0 || filtered[i - 1]!.section !== command.section);
          return (
            <div key={command.id}>
              {header && (
                <div className="palette-section">{t(`palette.sections.${command.section}`)}</div>
              )}
              <div
                id={`${id}-${command.id}`}
                role="option"
                aria-selected={command === current}
                className="palette-item"
                onPointerMove={() => setActive(i)}
                onClick={() => command.run()}
              >
                {command.icon}
                <span>{command.label}</span>
                {command.shortcut && <Kbd shortcut={command.shortcut} />}
              </div>
            </div>
          );
        })}
      </div>
    </Dialog>
  );
}
