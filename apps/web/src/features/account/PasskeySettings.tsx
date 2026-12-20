import type { PasskeySummary } from '@omnory/api-client';
import { Button } from '@omnory/ui';
import { Fingerprint, Pencil, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useServices } from '../../app/services';
import { formatDateTime, formatRelative, useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { deviceLabel } from '../sync/controller';
import { accountError } from './account-utils';

export function PasskeySettings({ onError }: { onError: (message: string) => void }) {
  const t = useT();
  const { account } = useServices();
  const supported = account.passkeySupported();
  const [passkeys, setPasskeys] = useState<PasskeySummary[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const load = useCallback(() => {
    void account
      .passkeys()
      .then(setPasskeys)
      .catch(() => setPasskeys(null));
  }, [account]);
  useEffect(load, [load]);

  const run = async (task: () => Promise<string | null>) => {
    setBusy(true);
    try {
      const message = await task();
      if (message) useUi.getState().toast({ message, tone: 'success' });
      load();
    } catch (error) {
      if ((error as Error).name !== 'NotAllowedError') onError(accountError(t, error));
    } finally {
      setBusy(false);
    }
  };

  if (!passkeys) return null;
  return (
    <section className="settings-block" aria-labelledby="account-passkeys-title">
      <span className="settings-label" id="account-passkeys-title">
        {t('account.passkey.title')}
      </span>
      <p className="ui-hint">
        {supported ? t('account.passkey.body') : t('account.passkey.unsupported')}
      </p>
      {passkeys.length === 0 ? (
        <p className="ui-hint">{t('account.passkey.none')}</p>
      ) : (
        <ul className="device-list" data-testid="account-passkeys">
          {passkeys.map((passkey) => (
            <li key={passkey.id}>
              {renaming?.id === passkey.id ? (
                <form
                  className="passkey-rename"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const name = renaming.name.trim();
                    setRenaming(null);
                    if (name && name !== passkey.name)
                      void run(async () => {
                        await account.renamePasskey(passkey.id, name);
                        return null;
                      });
                  }}
                >
                  <input
                    className="ui-input"
                    aria-label={t('account.passkey.renameLabel')}
                    maxLength={60}
                    autoFocus
                    value={renaming.name}
                    onChange={(event) => setRenaming({ id: passkey.id, name: event.target.value })}
                    onBlur={(event) => event.currentTarget.form?.requestSubmit()}
                    onKeyDown={(event) => {
                      if (event.key !== 'Escape') return;
                      event.stopPropagation();
                      setRenaming(null);
                    }}
                  />
                </form>
              ) : (
                <span className="passkey-name">
                  <Fingerprint size={14} aria-hidden="true" />
                  {passkey.name}
                </span>
              )}
              <time>
                {passkey.lastUsedAt
                  ? t('account.passkey.used', {
                      when: formatRelative(t.locale, passkey.lastUsedAt),
                    })
                  : t('account.passkey.created', {
                      date: formatDateTime(t.locale, passkey.createdAt),
                    })}
              </time>
              <span className="passkey-actions">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  aria-label={`${t('account.passkey.rename')}: ${passkey.name}`}
                  icon={<Pencil size={13} aria-hidden="true" />}
                  onClick={() => setRenaming({ id: passkey.id, name: passkey.name })}
                />
                <Button
                  size="sm"
                  variant="danger-ghost"
                  disabled={busy}
                  aria-label={`${t('account.passkey.remove')}: ${passkey.name}`}
                  icon={<Trash2 size={13} aria-hidden="true" />}
                  onBlur={() => setConfirming(null)}
                  onClick={() => {
                    if (confirming !== passkey.id) {
                      setConfirming(passkey.id);
                      return;
                    }
                    setConfirming(null);
                    void run(async () => {
                      await account.removePasskey(passkey.id);
                      return t('account.passkey.removed');
                    });
                  }}
                >
                  {confirming === passkey.id ? t('account.passkey.removeConfirm') : null}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {supported && (
        <div className="settings-actions">
          <Button
            size="sm"
            disabled={busy}
            icon={<Fingerprint size={14} aria-hidden="true" />}
            onClick={() =>
              void run(async () => {
                await account.addPasskey(
                  t('account.passkey.defaultName', { device: deviceLabel() }),
                );
                return t('account.passkey.added');
              })
            }
          >
            {t('account.passkey.add')}
          </Button>
        </div>
      )}
    </section>
  );
}
