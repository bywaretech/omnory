import { useSyncExternalStore } from 'react';
import { Kbd, MenuButton, IconButton } from '@omnory/ui';
import {
  Archive,
  Download,
  Focus,
  Keyboard,
  Lock,
  MoreHorizontal,
  PanelRight,
  ScanText,
  Search,
  Share2,
  Settings,
  ShieldCheck,
  Trash2,
  User,
} from 'lucide-react';
import { LogoMark } from '../../app/Logo';
import { useActions } from '../../app/ActionsContext';
import { useServices, useVaultSettings } from '../../app/services';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { useOcrStatus } from '../ocr/useOcrStatus';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';
import { Avatar } from '../account/avatar';
import { PresenceStack } from '../presence/PresenceStack';
import { SaveStatus } from './SaveStatus';

export function TopBar({ onLock }: { onLock: () => void }) {
  const t = useT();
  const services = useServices();
  const account = useSyncExternalStore(services.account.subscribe, services.account.getState);
  const profile =
    account.phase === 'signed-in' || account.phase === 'offline'
      ? account.account?.profile
      : undefined;
  const actions = useActions();
  const settings = useVaultSettings();
  const inspectorOpen = useUi((s) => s.inspectorOpen);
  const ocrStatus = useOcrStatus();

  return (
    <header className="topbar">
      <div className="topbar-left">
        <LogoMark size={20} />
        <WorkspaceSwitcher
          currentName={settings.spaceName}
          onRename={(spaceName) => services.updateSettings({ spaceName })}
        />
        <IconButton
          label={t('sharing.open')}
          icon={<Share2 size={16} aria-hidden="true" />}
          onClick={() => useUi.getState().openDialog({ type: 'sharing' })}
        />
      </div>
      <button
        type="button"
        className="search-trigger"
        data-tour="search"
        onClick={() => useUi.getState().openDialog({ type: 'search' })}
        aria-keyshortcuts="Control+K Meta+K"
      >
        <Search size={15} aria-hidden="true" />
        <span>{t('topbar.search')}</span>
        <Kbd shortcut="mod+k" />
      </button>
      <div className="topbar-right">
        <PresenceStack />
        <div className="topbar-pills">
          <div className="topbar-pill">
            <SaveStatus />
          </div>
          {services.ocr && !ocrStatus.unavailable && (
            <span
              className="topbar-pill topbar-pill-ocr"
              data-busy={ocrStatus.current ? true : undefined}
              title={ocrStatus.current ? t('ocr.running') : t('pills.ocrHint')}
            >
              <ScanText size={13} aria-hidden="true" />
              <span>{ocrStatus.current ? t('pills.ocrBusy') : t('pills.localOcr')}</span>
            </span>
          )}
          <button
            type="button"
            className="topbar-pill topbar-pill-privacy"
            data-tour="privacy"
            data-protected={services.mode.protected || undefined}
            title={services.mode.protected ? t('pills.privateHint') : t('pills.localHint')}
            onClick={() => useUi.getState().openDialog({ type: 'settings', tab: 'privacy' })}
          >
            {services.mode.protected ? (
              <Lock size={12} aria-hidden="true" />
            ) : (
              <ShieldCheck size={13} aria-hidden="true" />
            )}
            <span>{services.mode.protected ? t('pills.private') : t('pills.local')}</span>
          </button>
        </div>
        <IconButton
          label={t('topbar.inspector')}
          shortcut="mod+i"
          icon={<PanelRight size={16} />}
          active={inspectorOpen}
          onClick={() => useUi.getState().setInspector(!inspectorOpen)}
          tooltipSide="bottom"
        />
        <IconButton
          label={t('rail.account')}
          icon={
            account.phase === 'signed-out' ? (
              <User size={15} />
            ) : (
              <Avatar
                value={profile?.avatar}
                name={profile?.name}
                fallbackKey={account.email}
                className="topbar-avatar"
              />
            )
          }
          tooltipSide="bottom"
          onClick={() => useUi.getState().openDialog({ type: 'settings', tab: 'account' })}
        />
        <MenuButton
          label={t('topbar.menu')}
          icon={<MoreHorizontal size={16} />}
          align="end"
          entries={() => [
            {
              id: 'export',
              label: t('topbar.export'),
              icon: <Download size={15} />,
              shortcut: 'mod+shift+e',
              onSelect: () =>
                useUi.getState().openDialog({ type: 'export', ids: actions.selectedIds() }),
            },
            {
              id: 'backup',
              label: t('topbar.backup'),
              icon: <Archive size={15} />,
              onSelect: () => useUi.getState().openDialog({ type: 'settings', tab: 'data' }),
            },
            {
              id: 'trash',
              label: t('topbar.trash'),
              icon: <Trash2 size={15} />,
              onSelect: () => {
                useUi.getState().setListFilter({ trash: true, kind: null });
                useUi.getState().setView('list');
              },
            },
            { id: 'sep1', separator: true },
            {
              id: 'focus',
              label: t('topbar.focusMode'),
              icon: <Focus size={15} />,
              shortcut: 'mod+\\',
              onSelect: () => useUi.getState().setFocusMode(true),
            },
            {
              id: 'shortcuts',
              label: t('topbar.shortcuts'),
              icon: <Keyboard size={15} />,
              shortcut: 'shift+?',
              onSelect: () => useUi.getState().openDialog({ type: 'shortcuts' }),
            },
            {
              id: 'settings',
              label: t('topbar.settings'),
              icon: <Settings size={15} />,
              shortcut: 'mod+,',
              onSelect: () => useUi.getState().openDialog({ type: 'settings', tab: 'general' }),
            },
            ...(services.mode.protected
              ? [
                  { id: 'sep2', separator: true as const },
                  {
                    id: 'lock',
                    label: t('topbar.lockVault'),
                    icon: <Lock size={15} />,
                    shortcut: 'mod+shift+l',
                    onSelect: onLock,
                  },
                ]
              : []),
          ]}
        />
      </div>
    </header>
  );
}
