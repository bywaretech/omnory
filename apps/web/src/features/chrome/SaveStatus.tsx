import type { SaveStatus as Status } from '@omnory/application';
import { useSyncExternalStore } from 'react';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';

export function SaveStatus() {
  const t = useT();
  const { persistence, mode } = useServices();
  const status: Status = useSyncExternalStore(persistence.subscribe, persistence.getStatus);
  if (mode.temporary) {
    return (
      <span className="save-status" data-phase="temporary" role="status">
        <span className="dot" aria-hidden="true" />
        {t('status.temporary')}
      </span>
    );
  }
  const label =
    status.phase === 'saving' || status.phase === 'pending'
      ? t('status.saving')
      : status.phase === 'error'
        ? status.error.code === 'storage.quota'
          ? t('status.quota')
          : t('status.error')
        : t('status.savedShort');
  return (
    <span
      className="save-status"
      data-phase={status.phase}
      role="status"
      aria-live="polite"
      title={status.phase === 'error' ? t('status.detailsError') : t('status.detailsSaved')}
    >
      <span className="dot" aria-hidden="true" />
      <span className="save-label">{label}</span>
      {status.phase === 'error' && (
        <button type="button" className="link-button" onClick={() => void persistence.retry()}>
          {t('status.retry')}
        </button>
      )}
    </span>
  );
}
