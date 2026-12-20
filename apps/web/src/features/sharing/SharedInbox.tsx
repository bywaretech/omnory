import { type WorkspaceShare } from '@omnory/api-client';
import { Button } from '@omnory/ui';
import { useEffect, useState } from 'react';
import { useServices } from '../../app/services';
import { formatDateTime, useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { sharingApi, sharingError } from './useSharing';
export function SharedInbox() {
  const t = useT(),
    { account } = useServices();
  const [shares, setShares] = useState<WorkspaceShare[]>([]),
    [error, setError] = useState<unknown>(null);
  useEffect(() => {
    let live = true;
    void sharingApi.inbox(account.sessionToken()).then(
      (v) => {
        if (live) setShares(v.shares);
      },
      (e) => {
        if (live) setError(e);
      },
    );
    return () => {
      live = false;
    };
  }, [account]);
  return (
    <section className="settings-block">
      <h3 className="settings-label">{t('sharing.inbox')}</h3>
      {error ? (
        <span className="ui-error" role="alert">
          {sharingError(t, error)}
        </span>
      ) : shares.length ? (
        <ul className="sharing-list">
          {shares.map((s) => (
            <li key={s.id}>
              <div>
                <strong>
                  {s.owner?.name || s.owner?.email || t('sharing.sharedWorkspace')} ·{' '}
                  {s.id.slice(0, 8)}
                </strong>
                <span className="ui-hint">
                  {t(s.role === 'editor' ? 'sharing.editor' : 'sharing.viewer')} ·{' '}
                  {formatDateTime(t.locale, s.expiresAt)}
                </span>
              </div>
              <Button
                size="sm"
                onClick={() => useUi.getState().openDialog({ type: 'acceptShare', id: s.id })}
              >
                {t('sharing.accept')}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="ui-hint">{t('sharing.noInvites')}</p>
      )}
    </section>
  );
}
