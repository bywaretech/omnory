import type { WorkspaceShare } from '@omnory/api-client';
import { Button } from '@omnory/ui';
import { Link2, Mail } from 'lucide-react';
import { useState } from 'react';
import { useServices } from '../../app/services';
import { formatDateTime, useT } from '../../i18n';
import { sharingApi, sharingError } from './useSharing';
const state = (s: WorkspaceShare) =>
  s.revoked ? 'revoked' : s.expiresAt < Date.now() ? 'expired' : 'active';

export function SharingAccessList({
  shares,
  busy,
  run,
  refresh,
  publicOrigin,
  onRevoke,
  loadError,
}: {
  shares: WorkspaceShare[];
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
  publicOrigin: string;
  onRevoke: (id: string) => void;
  loadError: unknown;
}) {
  const t = useT(),
    services = useServices();
  const [confirm, setConfirm] = useState<string | null>(null),
    [copiedId, setCopiedId] = useState<string | null>(null);
  return (
    <section className="settings-block">
      <div className="settings-row">
        <h3 className="settings-label">{t('sharing.manage')}</h3>
        <Button size="sm" disabled={busy} onClick={() => void run(refresh)}>
          {t('sharing.refresh')}
        </Button>
      </div>
      <p className="ui-hint">{t('sharing.revokeHint')}</p>
      {loadError ? (
        <span className="ui-error" role="alert">
          {sharingError(t, loadError)}
        </span>
      ) : shares.length === 0 ? (
        <p className="ui-hint">{t('sharing.empty')}</p>
      ) : (
        <ul className="sharing-list">
          {shares.map((s) => (
            <li key={s.id} data-state={state(s)}>
              <span className="sharing-item-icon" aria-hidden="true">
                {s.email ? <Mail size={15} /> : <Link2 size={15} />}
              </span>
              <div className="sharing-item-main">
                <strong>{s.email || t('sharing.link')}</strong>
                <span className="sharing-item-meta">
                  <span className="badge">
                    {t(s.role === 'editor' ? 'sharing.editor' : 'sharing.viewer')}
                  </span>
                  <span className="badge" data-tone={state(s)}>
                    {t(`sharing.${state(s)}`)}
                  </span>
                  <span className="ui-hint">{formatDateTime(t.locale, s.expiresAt)}</span>
                </span>
              </div>
              <div className="sharing-item-actions">
                {!s.revoked && s.expiresAt > Date.now() && (
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        if (!navigator.clipboard) throw new Error('clipboard');
                        await navigator.clipboard.writeText(`${publicOrigin}/share/${s.id}`);
                        setCopiedId(s.id);
                      })
                    }
                  >
                    {copiedId === s.id ? t('common.copied') : t('sharing.copyLink')}
                  </Button>
                )}
                {!s.revoked && (
                  <Button
                    size="sm"
                    variant="danger-ghost"
                    disabled={busy}
                    onClick={() => setConfirm(s.id)}
                  >
                    {t('sharing.revoke')}
                  </Button>
                )}
                {confirm === s.id && (
                  <div className="settings-actions">
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await sharingApi.revoke(services.account.sessionToken(), s.id);
                          setConfirm(null);
                          onRevoke(s.id);
                          await refresh();
                        })
                      }
                    >
                      {t('sharing.confirmRevoke')}
                    </Button>
                    <Button size="sm" disabled={busy} onClick={() => setConfirm(null)}>
                      {t('common.cancel')}
                    </Button>
                  </div>
                )}
              </div>
              {s.members?.map((m) => (
                <div className="sharing-member" key={m.id}>
                  <span>
                    {m.name || m.email} <span className="ui-hint">{m.email}</span>
                  </span>
                  {m.revoked ? (
                    <span className="ui-hint">{t('sharing.removed')}</span>
                  ) : (
                    !s.revoked && (
                      <Button
                        size="sm"
                        variant="danger-ghost"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await sharingApi.remove(services.account.sessionToken(), s.id, m.id);
                            await refresh();
                          })
                        }
                      >
                        {t('sharing.removeMember')}
                      </Button>
                    )
                  )}
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
