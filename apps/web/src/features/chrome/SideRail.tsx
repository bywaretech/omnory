import { IconButton, MenuButton } from '@omnory/ui';
import {
  AppWindow,
  Bookmark,
  CalendarDays,
  CheckSquare,
  Code2,
  Frame,
  LayoutTemplate,
  Mic,
  Network,
  Zap,
  Home,
  LayoutDashboard,
  LayoutGrid,
  Layers,
  Link2,
  Paperclip,
  Plus,
  Settings,
  Table2,
  Type,
} from 'lucide-react';
import { useActions } from '../../app/ActionsContext';
import { useVaultSettings } from '../../app/services';
import { useT } from '../../i18n';
import { cameraStore } from '../../state/camera';
import { useUi, type View } from '../../state/ui';
import { SyncIndicator } from '../sync/SyncIndicator';

export function SideRail() {
  const t = useT();
  const actions = useActions();
  const view = useUi((s) => s.view);
  const settings = useVaultSettings();

  const viewOptions: { value: View; label: string; icon: React.ReactNode }[] = [
    { value: 'canvas', label: t('topbar.canvas'), icon: <Home size={17} aria-hidden="true" /> },
    { value: 'list', label: t('topbar.list'), icon: <Layers size={17} aria-hidden="true" /> },
    {
      value: 'timeline',
      label: t('rail.timeline'),
      icon: <CalendarDays size={17} aria-hidden="true" />,
    },
    {
      value: 'gallery',
      label: t('topbar.gallery'),
      icon: <LayoutGrid size={17} aria-hidden="true" />,
    },
    {
      value: 'graph',
      label: t('daily.graph.title'),
      icon: <Network size={17} aria-hidden="true" />,
    },
  ];

  return (
    <nav className="siderail" aria-label={t('rail.navigation')} data-stop-canvas>
      <div
        className="siderail-group"
        role="radiogroup"
        aria-label={t('topbar.views')}
        data-tour="views"
      >
        {viewOptions.map((option) => {
          const active = view === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={option.label}
              title={option.label}
              className="siderail-btn"
              data-active={active || undefined}
              onClick={() => useUi.getState().setView(option.value)}
            >
              {option.icon}
            </button>
          );
        })}
      </div>

      <span className="siderail-sep" aria-hidden="true" />

      <div className="siderail-group">
        <IconButton
          data-tour="capture"
          label={t('daily.capture.title')}
          shortcut="mod+shift+n"
          icon={<Zap size={17} />}
          tooltipSide="right"
          onClick={() => useUi.getState().openDialog({ type: 'capture' })}
        />
        <IconButton
          label={t('rail.miniapps')}
          icon={<AppWindow size={17} />}
          tooltipSide="right"
          onClick={() => useUi.getState().openDialog({ type: 'miniapps' })}
        />
        <IconButton
          data-tour="organizer"
          label={t('organizer.trigger')}
          icon={<LayoutDashboard size={17} />}
          tooltipSide="right"
          onClick={() => useUi.getState().openDialog({ type: 'organizer' })}
        />
        <MenuButton
          label={t('zoom.bookmark')}
          icon={<Bookmark size={17} />}
          entries={() => [
            {
              id: 'save-bookmark',
              label: t('zoom.bookmark'),
              icon: <Bookmark size={14} />,
              onSelect: actions.saveBookmark,
            },
            ...(settings.bookmarks.length > 0
              ? [
                  { id: 'sep-bm', separator: true as const },
                  ...settings.bookmarks.map((b) => ({
                    id: b.id,
                    label: b.name,
                    onSelect: () => {
                      useUi.getState().setView('canvas');
                      cameraStore.travel(b.camera);
                    },
                  })),
                ]
              : []),
          ]}
        />
        <MenuButton
          label={t('rail.createBlock')}
          icon={<Plus size={17} />}
          entries={[
            {
              id: 'text',
              label: t('dock.text'),
              icon: <Type size={15} />,
              shortcut: 't',
              onSelect: () => actions.insert('text'),
            },
            {
              id: 'checklist',
              label: t('dock.checklist'),
              icon: <CheckSquare size={15} />,
              shortcut: 'l',
              onSelect: () => actions.insert('checklist'),
            },
            {
              id: 'code',
              label: t('dock.code'),
              icon: <Code2 size={15} />,
              shortcut: 'c',
              onSelect: () => actions.insert('code'),
            },
            {
              id: 'table',
              label: t('dock.table'),
              icon: <Table2 size={15} />,
              onSelect: () => actions.insert('table'),
            },
            {
              id: 'link',
              label: t('dock.link'),
              icon: <Link2 size={15} />,
              onSelect: () => actions.insert('link'),
            },
            {
              id: 'frame',
              label: t('daily.frame.create'),
              icon: <Frame size={15} />,
              shortcut: 's',
              onSelect: () => actions.createFrame(),
            },
            {
              id: 'voice',
              label: t('daily.recorder.start'),
              icon: <Mic size={15} />,
              onSelect: () => window.dispatchEvent(new CustomEvent('omnory:record-voice')),
            },
            {
              id: 'templates',
              label: t('daily.templates.title'),
              icon: <LayoutTemplate size={15} />,
              onSelect: () => useUi.getState().openDialog({ type: 'templates' }),
            },
            { id: 'sep', separator: true },
            {
              id: 'file',
              label: t('dock.file'),
              icon: <Paperclip size={15} />,
              shortcut: 'mod+o',
              onSelect: () => document.getElementById('omnory-file-input')?.click(),
            },
          ]}
        />
      </div>

      <div className="siderail-bottom">
        <SyncIndicator />
        <IconButton
          label={t('topbar.settings')}
          shortcut="mod+,"
          icon={<Settings size={17} />}
          tooltipSide="right"
          onClick={() => useUi.getState().openDialog({ type: 'settings', tab: 'general' })}
        />
      </div>
    </nav>
  );
}
