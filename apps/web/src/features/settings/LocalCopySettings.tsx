import { Button, Callout } from '@omnory/ui';
import { useState, useSyncExternalStore } from 'react';
import { useServices } from '../../app/services';
import { formatDateTime, useT } from '../../i18n';
import { useUi } from '../../state/ui';

export function LocalCopySettings() {
  const t = useT();
  const services = useServices();
  const copy = services.localCopy;
  const status = useSyncExternalStore(copy.subscribe, copy.getStatus);
  const [error, setError] = useState(false);
  const run = async (action: () => Promise<void>) => {
    setError(false);
    try {
      await action();
    } catch (e) {
      if ((e as DOMException).name !== 'AbortError') setError(true);
    }
  };
  return (
    <div className="settings-block">
      <span className="settings-label">{t('localCopy.title')}</span>
      <p className="ui-hint">
        {services.platform.capabilities.kind === 'desktop'
          ? t('localCopy.desktop')
          : t('localCopy.browser')}
      </p>
      {copy.supported ? (
        <>
          <p className="ui-hint">{t('localCopy.hint')}</p>
          <div role="status" aria-live="polite">
            {t(`localCopy.${status.phase}`)} {status.name && <span> · {status.name}</span>}
            {status.at && (
              <span className="ui-hint">
                {t('localCopy.updated', { when: formatDateTime(t.locale, status.at) })}
              </span>
            )}
          </div>
          {!services.mode.protected ? (
            <div className="settings-actions">
              <Button
                size="sm"
                onClick={() => useUi.getState().openDialog({ type: 'protect', mode: 'enable' })}
              >
                {t('settings.enable')}
              </Button>
            </div>
          ) : (
            <div className="settings-actions">
              <Button
                size="sm"
                disabled={status.phase === 'writing'}
                onClick={() =>
                  void run(() =>
                    status.phase === 'off'
                      ? copy.connect()
                      : status.phase === 'permission'
                        ? copy.authorize()
                        : copy.update(),
                  )
                }
              >
                {status.phase === 'off'
                  ? t('localCopy.connect')
                  : status.phase === 'permission'
                    ? t('localCopy.authorize')
                    : t('localCopy.update')}
              </Button>
              {status.phase !== 'off' && (
                <Button
                  size="sm"
                  disabled={status.phase === 'writing'}
                  onClick={() => void run(() => copy.disconnect())}
                >
                  {t('localCopy.disconnect')}
                </Button>
              )}
            </div>
          )}
          {(error || status.phase === 'error') && (
            <Callout tone="warning">{t('localCopy.failed')}</Callout>
          )}
        </>
      ) : (
        services.platform.capabilities.kind === 'web' && (
          <p className="ui-hint">{t('localCopy.unsupported')}</p>
        )
      )}
    </div>
  );
}
