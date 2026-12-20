import { ApiError, type WorkspaceShare, type ShareRole } from '@omnory/api-client';
import { Button, Callout, Dialog } from '@omnory/ui';
import { Check, Copy, Eye, Link2, Mail, Pencil } from 'lucide-react';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useServices, useVaultSettings } from '../../app/services';
import { useSpaceNavigation } from '../../app/space-context';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { useAccountState } from '../account/AccountPanel';
import { apiBaseUrl as sharingApiOrigin } from '../account/api-base';
import { SharingAccessList } from './SharingAccessList';
import { ShareChoice } from './ShareChoice';
import { protectShare } from './crypto';
import { sharingApi, sharingError } from './useSharing';

export default function SharingDialog() {
  const t = useT(),
    services = useServices(),
    settings = useVaultSettings(),
    nav = useSpaceNavigation(),
    account = useAccountState();
  const catalog = useSyncExternalStore(
    nav?.manager.subscribe ?? (() => () => undefined),
    nav?.manager.getSnapshot ?? (() => null),
  );
  const [shares, setShares] = useState<WorkspaceShare[]>([]),
    [role, setRole] = useState<ShareRole>('editor'),
    [mode, setMode] = useState<'link' | 'email'>('link');
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [days, setDays] = useState('7'),
    [created, setCreated] = useState<WorkspaceShare | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [copied, setCopied] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const vault = useSyncExternalStore(services.sync.subscribe, () => services.sync.vaultId);
  const [cloudReady, setCloudReady] = useState(false);
  useEffect(() => {
    let live = true;
    void services.cloudReady.then(() => {
      if (live) setCloudReady(true);
    });
    return () => {
      live = false;
    };
  }, [services]);
  const [fullAt, setFullAt] = useState<number | null>(null);
  const seats = useCallback(async () => {
    const usage = await services.sync.usage().catch(() => null);
    const people = usage?.limits.people;
    const full =
      usage &&
      (people === undefined
        ? usage.devices >= usage.limits.devices
        : (usage.people ?? 0) >= people);
    setFullAt(full ? (people ?? usage.limits.devices) : null);
  }, [services]);
  useEffect(() => {
    if (vault && services.accessRole === 'owner') void seats();
  }, [vault, services, seats, shares]);
  const refresh = async () => {
    if (vault && services.accessRole === 'owner' && services.account.signedIn)
      setShares((await sharingApi.list(services.account.sessionToken(), vault)).shares);
    setLoadError(null);
  };
  useEffect(() => {
    let live = true;
    if (vault && services.accessRole === 'owner' && services.account.signedIn)
      void sharingApi.list(services.account.sessionToken(), vault).then(
        (v) => {
          if (live) setShares(v.shares);
        },
        (e: unknown) => {
          if (live) setLoadError(e);
        },
      );
    return () => {
      live = false;
    };
  }, [vault, services]);
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(sharingError(t, e));
    } finally {
      setBusy(false);
    }
  };
  const publicOrigin =
    services.platform.capabilities.kind === 'web'
      ? location.origin
      : new URL(import.meta.env['VITE_OMNORY_APP_URL'] || sharingApiOrigin()).origin;
  const notOwner = loadError instanceof ApiError && loadError.code === 'not_owner';
  const url = created ? `${publicOrigin}/share/${created.id}` : '';
  return (
    <Dialog
      open
      size="lg"
      title={t('sharing.title')}
      onClose={() => !busy && useUi.getState().closeDialog()}
    >
      <div className="ui-dialog-body form-stack sharing-dialog">
        <p className="ui-hint">{t('sharing.intro')}</p>
        {nav && catalog && (
          <label className="ui-field">
            <span className="ui-label">{t('sharing.workspace')}</span>
            <select
              className="ui-select"
              aria-label={t('sharing.workspace')}
              value={nav.currentId}
              disabled={busy}
              onChange={(e) =>
                void run(async () => {
                  await nav.switchSpace(e.target.value);
                  useUi.getState().openDialog({ type: 'sharing' });
                })
              }
            >
              {catalog.spaces.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name || t('topbar.defaultSpace')}
                </option>
              ))}
            </select>
          </label>
        )}
        {!nav && <strong>{settings.spaceName || t('topbar.defaultSpace')}</strong>}
        {services.accessRole !== 'owner' ? (
          <Callout>{t('sharing.collaboratorHint')}</Callout>
        ) : !cloudReady ? (
          <Callout>{t('common.loading')}</Callout>
        ) : account.phase !== 'signed-in' ? (
          <Callout>
            <p>{t('sharing.signInOwner')}</p>
            <Button
              onClick={() => useUi.getState().openDialog({ type: 'settings', tab: 'account' })}
            >
              {t('sync.goToAccount')}
            </Button>
          </Callout>
        ) : !vault ? (
          <Callout>
            <p>{t('sharing.enableCloud')}</p>
            <Button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await services.sync.create();
                  await services.sync.syncNow();
                  setShares([]);
                })
              }
            >
              {t('sync.create')}
            </Button>
          </Callout>
        ) : notOwner ? (
          <Callout tone="warning">
            <p>{t('sharing.notOwner')}</p>
            <p className="ui-hint">{t('sharing.rebindHint', { email: account.email })}</p>
            <div className="settings-actions">
              <Button
                variant="primary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await services.sync.forget();
                    await services.sync.create();
                    await services.sync.syncNow();
                    setShares([]);
                    setLoadError(null);
                  })
                }
              >
                {t('sharing.rebind')}
              </Button>
              <Button
                disabled={busy}
                onClick={() => useUi.getState().openDialog({ type: 'settings', tab: 'account' })}
              >
                {t('sync.goToAccount')}
              </Button>
            </div>
          </Callout>
        ) : (
          <>
            {fullAt !== null && (
              <Callout tone="warning">
                <p>{t('sharing.seatsFull', { limit: fullAt })}</p>
                <div className="settings-actions">
                  <Button
                    size="sm"
                    onClick={() => useUi.getState().openDialog({ type: 'settings', tab: 'sync' })}
                  >
                    {t('sharing.manageDevices')}
                  </Button>
                </div>
              </Callout>
            )}
            <form
              className="form-stack"
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  await services.persistence.requireSaved();
                  await services.sync.syncNow();
                  const secured = await protectShare(services.sync.sharingKey(), password);
                  const share = await sharingApi.create(services.account.sessionToken(), vault, {
                    ...secured,
                    role,
                    email: mode === 'email' ? email.trim() : null,
                    expiresAt: Date.now() + Number(days) * 86400_000,
                  });
                  setCreated(share);
                  setPassword('');
                  setCopied(false);
                  await refresh();
                });
              }}
            >
              <ShareChoice
                layout="segmented"
                label={t('sharing.method')}
                value={mode}
                disabled={busy}
                onChange={setMode}
                options={[
                  { value: 'link', label: t('sharing.link'), icon: <Link2 size={15} /> },
                  { value: 'email', label: t('sharing.byEmail'), icon: <Mail size={15} /> },
                ]}
              />
              {mode === 'email' && (
                <label className="ui-field">
                  <span className="ui-label">{t('account.email')}</span>
                  <input
                    className="ui-input"
                    type="email"
                    aria-label={t('account.email')}
                    aria-describedby="sharing-email-hint"
                    maxLength={254}
                    required
                    disabled={busy}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                  <span id="sharing-email-hint" className="ui-hint">
                    {t('sharing.emailHint')}
                  </span>
                </label>
              )}
              <ShareChoice
                layout="cards"
                label={t('sharing.permission')}
                value={role}
                disabled={busy}
                onChange={setRole}
                options={[
                  {
                    value: 'editor',
                    label: t('sharing.editor'),
                    hint: t('sharing.editorHint'),
                    icon: <Pencil size={16} />,
                  },
                  {
                    value: 'viewer',
                    label: t('sharing.viewer'),
                    hint: t('sharing.viewerHint'),
                    icon: <Eye size={16} />,
                  },
                ]}
              />
              <label className="ui-field">
                <span className="ui-label">{t('sharing.password')}</span>
                <input
                  className="ui-input"
                  type="password"
                  aria-label={t('sharing.password')}
                  aria-describedby="sharing-password-hint"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={256}
                  required
                  disabled={busy}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <span id="sharing-password-hint" className="ui-hint">
                  {t('sharing.passwordHint')}
                </span>
              </label>
              <ShareChoice
                layout="segmented"
                label={t('sharing.expiry')}
                value={days}
                disabled={busy}
                onChange={setDays}
                options={[1, 7, 30, 90].map((d) => ({
                  value: String(d),
                  label: t(d === 1 ? 'sharing.day' : 'sharing.days', { count: d }),
                }))}
              />
              <div className="sharing-submit">
                <Button type="submit" variant="primary" disabled={busy || password.length < 12}>
                  {busy
                    ? t('common.loading')
                    : t(mode === 'email' ? 'sharing.invite' : 'sharing.create')}
                </Button>
              </div>
            </form>
            {created && (
              <section className="sharing-result" aria-label={t('sharing.created')}>
                <strong role="status" className="sharing-result-title">
                  <Check size={15} aria-hidden="true" />
                  {t(created.email ? 'sharing.invited' : 'sharing.created')}
                </strong>
                <div className="ui-field">
                  <label className="ui-label" htmlFor="sharing-link-url">
                    {t('sharing.link')}
                  </label>
                  <div className="sharing-link-row">
                    <input
                      id="sharing-link-url"
                      className="ui-input"
                      readOnly
                      value={url}
                      onFocus={(e) => e.target.select()}
                    />
                    <Button
                      disabled={busy}
                      icon={copied ? <Check size={14} /> : <Copy size={14} />}
                      onClick={() =>
                        void run(async () => {
                          if (!navigator.clipboard) throw new Error('clipboard');
                          await navigator.clipboard.writeText(url);
                          setCopied(true);
                        })
                      }
                    >
                      {copied ? t('common.copied') : t('sharing.copyLink')}
                    </Button>
                  </div>
                </div>
                <p className="ui-hint">{t('sharing.sendSeparately')}</p>
              </section>
            )}
            <SharingAccessList
              shares={shares}
              busy={busy}
              run={run}
              refresh={refresh}
              publicOrigin={publicOrigin}
              loadError={loadError}
              onRevoke={(id) => {
                if (created?.id === id) setCreated(null);
              }}
            />
          </>
        )}
        {error && (
          <span className="ui-error" role="alert">
            {error}
          </span>
        )}
      </div>
    </Dialog>
  );
}
