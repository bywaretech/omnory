import { Cloud, CloudAlert, RefreshCw, DatabaseBackup } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { blockedMessage, useSyncStatus } from './SyncPanel';

export function SyncIndicator() {
  const t = useT();
  const { sync, localCopy, platform, mode } = useServices();
  const copy = useSyncExternalStore(localCopy.subscribe, localCopy.getStatus);
  const configured = useSyncExternalStore(sync.subscribe, () => sync.configured);
  const status = useSyncStatus();
  if (!configured)
    return platform.capabilities.kind === 'web' && !mode.temporary ? (
      <button
        type="button"
        className="ui-icon-btn sync-indicator"
        data-size="sm"
        title={t(copy.phase === 'ready' ? 'localCopy.ready' : 'localCopy.browserRisk')}
        aria-label={t('localCopy.manage')}
        onClick={() => useUi.getState().openDialog({ type: 'settings', tab: 'data' })}
      >
        <DatabaseBackup size={14} />
      </button>
    ) : null;
  const phase = status?.phase ?? 'idle';
  const label =
    phase === 'paused'
      ? t('cloud.paused')
      : phase === 'syncing'
        ? t('sync.syncing')
        : phase === 'blocked' && status?.phase === 'blocked'
          ? blockedMessage(t, status)
          : phase === 'error'
            ? t('sync.error', { message: status && 'message' in status ? status.message : '' })
            : t('sync.tab');
  return (
    <button
      type="button"
      className="ui-icon-btn sync-indicator"
      data-size="sm"
      data-phase={phase}
      aria-label={t('sync.indicator', { state: label })}
      title={label}
      onClick={() => useUi.getState().openDialog({ type: 'settings', tab: 'sync' })}
    >
      {phase === 'syncing' ? (
        <RefreshCw size={14} />
      ) : phase === 'error' || phase === 'blocked' ? (
        <CloudAlert size={14} />
      ) : (
        <Cloud size={14} />
      )}
    </button>
  );
}
