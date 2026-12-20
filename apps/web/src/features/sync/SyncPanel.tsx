import type { DeviceInfo, SyncStatus, VaultUsage } from '@omnory/sync';
import { ApiError } from '@omnory/api-client';
import { Button, Callout, Switch } from '@omnory/ui';
import { Cloud, Laptop, RefreshCw, Trash2, Unplug } from 'lucide-react';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useServices, useVaultSettings } from '../../app/services';
import { formatBytes, formatRelative, useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { accountError, useAccountState } from '../account/AccountPanel';

import { SyncCodes } from './SyncCodes';

type T = ReturnType<typeof useT>;

export function blockedMessage(t: T, status: Extract<SyncStatus, { phase: 'blocked' }>): string {
  const detail = status.detail;
  const bytes = (key: string) => formatBytes(t.locale, Number(detail[key] ?? 0));
  if (status.reason === 'region') return t('account.errors.backup_region_blocked');
  if (status.reason === 'quota')
    return t('sync.blocked.quota', { used: bytes('usedBytes'), limit: bytes('limitBytes') });
  if (status.reason === 'file') return t('sync.blocked.file', { limit: bytes('limitBytes') });
  if (status.reason === 'devices')
    return t('sync.blocked.devices', { limit: Number(detail['limit'] ?? 0) });
  return t('sync.blocked.auth');
}

export function useSyncStatus(): SyncStatus | null {
  const { sync } = useServices();
  return useSyncExternalStore(sync.subscribe, sync.getStatus);
}

export function SyncPanel() {
  const t = useT();
  const services = useServices();
  const { sync } = services;
  const status = useSyncStatus();
  const settings = useVaultSettings();
  useSyncExternalStore(sync.subscribe, () => sync.configured);
  const account = useAccountState();
  const [code, setCode] = useState('');
  const [usage, setUsage] = useState<VaultUsage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);
  const [confirming, setConfirming] = useState<'disconnect' | 'deleteRemote' | null>(null);
  const [devices, setDevices] = useState<{ self: string; devices: DeviceInfo[] } | null>(null);

  const owner = services.accessRole === 'owner';
  const refresh = useCallback(() => {
    if (!sync.configured || !owner) return;
    void sync
      .devices()
      .then(setDevices)
      .catch(() => setDevices(null));
    void sync
      .usage()
      .then(setUsage)
      .catch(() => setUsage(null));
  }, [sync, owner]);
  useEffect(refresh, [refresh, sync.configured]);

  const run = async (fn: () => Promise<unknown>, collaborator = false) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
      refresh();
    } catch (e) {
      const message = (e as Error).message;
      const offline = e instanceof ApiError && (e.status === 0 || e.status >= 500);
      setError(
        collaborator && !offline
          ? t('sharing.syncDenied')
          : message === 'code'
            ? t('sync.badCode')
            : message === 'account'
              ? t('sync.accountMismatch')
              : accountError(t, e),
      );
    } finally {
      setBusy(false);
    }
  };

  if (!sync.available) {
    return <Callout>{t('sync.unavailable')}</Callout>;
  }
  if (services.accessRole !== 'owner')
    return (
      <div className="sync-panel">
        <Callout>{t('sharing.collaboratorHint')}</Callout>
        <span className="ui-hint" role="status">
          {status?.phase === 'blocked'
            ? t('sharing.connectionLost')
            : status?.phase === 'error'
              ? t('sync.error', { message: status.message })
              : status?.phase === 'syncing'
                ? t('sync.syncing')
                : status?.lastSyncAt
                  ? t('sync.synced', { when: formatRelative(t.locale, status.lastSyncAt) })
                  : t('sync.waiting')}
        </span>
        {status?.phase === 'idle' && status.missing ? (
          <span className="ui-hint" role="status">
            {t('sync.missingAssets', { count: status.missing })}
          </span>
        ) : null}
        <Button disabled={busy} onClick={() => void run(() => sync.syncNow(), true)}>
          {t('sync.now')}
        </Button>
        {error && (
          <span role="alert" className="ui-error">
            {error}
          </span>
        )}
      </div>
    );
  const goToAccount = () => useUi.getState().openDialog({ type: 'settings', tab: 'account' });

  return (
    <div className="sync-panel">
      <header className="sync-overview">
        <Cloud size={22} aria-hidden="true" />
        <div>
          <h3>{t('sync.title')}</h3>
          <p className="ui-hint">{t('sync.localFirst')}</p>
        </div>
      </header>
      {!sync.configured && account.phase === 'signed-out' ? (
        <div className="settings-block">
          <span className="ui-hint">{t('sync.needAccount')}</span>
          <div className="settings-actions">
            <Button variant="primary" onClick={goToAccount}>
              {t('sync.goToAccount')}
            </Button>
          </div>
        </div>
      ) : !sync.configured && account.phase !== 'signed-in' ? (
        <Callout>
          {account.phase === 'offline' ? t('account.offline') : t('common.loading')}
        </Callout>
      ) : !sync.configured ? (
        <>
          <div className="settings-actions">
            <Button variant="primary" disabled={busy} onClick={() => void run(() => sync.create())}>
              {t('sync.create')}
            </Button>
          </div>
          <label className="ui-field">
            <span id="sync-join-label" className="ui-label">
              {t('sync.join')}
            </span>
            <textarea
              className="ui-textarea"
              rows={3}
              value={code}
              placeholder="omnory-sync:… / omnory-recovery:…"
              autoComplete="off"
              autoCapitalize="off"
              disabled={busy}
              aria-labelledby="sync-join-label"
              aria-describedby="sync-join-hint"
              spellCheck={false}
              onChange={(e) => setCode(e.target.value)}
            />
            <span id="sync-join-hint" className="ui-hint">
              {t('sync.joinHint')}
            </span>
          </label>
          <div className="settings-actions">
            <Button
              disabled={busy || code.trim().length < 20}
              onClick={() => void run(() => sync.join(code.trim()))}
            >
              {t('sync.joinAction')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="settings-row sync-status-card" data-phase={status?.phase}>
            <div>
              <span className="settings-label">{t('sync.status')}</span>
              <span className="ui-hint" role="status">
                {status?.phase === 'paused'
                  ? t('cloud.paused')
                  : status?.phase === 'syncing'
                    ? status.total
                      ? t('sync.downloading', { done: status.downloaded ?? 0, total: status.total })
                      : t('sync.syncing')
                    : status?.phase === 'blocked'
                      ? blockedMessage(t, status)
                      : status?.phase === 'error'
                        ? t('sync.error', { message: status.message })
                        : status?.lastSyncAt
                          ? t('sync.synced', { when: formatRelative(t.locale, status.lastSyncAt) })
                          : t('sync.waiting')}
              </span>
              {status?.phase === 'idle' && status.missing ? (
                <span className="ui-hint" role="status">
                  {t('sync.missingAssets', { count: status.missing })}
                </span>
              ) : null}
            </div>
            <Button
              size="sm"
              icon={<RefreshCw size={13} aria-hidden="true" />}
              disabled={busy || status?.phase === 'syncing'}
              onClick={() =>
                void run(async () => {
                  if (status?.phase === 'paused') await sync.setEnabled(true);
                  else if (status?.phase === 'blocked') sync.retryIfBlocked();
                  else await sync.syncNow();
                })
              }
            >
              {status?.phase === 'blocked' ? t('sync.retry') : t('sync.now')}
            </Button>
          </div>
          {status?.phase === 'blocked' &&
            status.reason !== 'auth' &&
            status.reason !== 'region' && (
              <div className="settings-actions">
                <Button size="sm" variant="primary" onClick={goToAccount}>
                  {t('sync.seePlans')}
                </Button>
              </div>
            )}
          {status?.phase === 'blocked' &&
            (status.reason === 'auth' || status.reason === 'region') && (
              <div className="settings-actions">
                <Button size="sm" variant="primary" onClick={goToAccount}>
                  {t('sync.goToAccount')}
                </Button>
              </div>
            )}
          {usage && (
            <span className="ui-hint" data-testid="sync-usage">
              {t('sync.usage', {
                used: formatBytes(t.locale, usage.usedBytes),
                limit:
                  usage.limits.storageBytes >= Number.MAX_SAFE_INTEGER
                    ? t('account.unlimited')
                    : formatBytes(t.locale, usage.limits.storageBytes),
              })}
            </span>
          )}
          <div className="settings-row">
            <div>
              <span className="settings-label">{t('daily.prefsSync.label')}</span>
              <span className="ui-hint">{t('daily.prefsSync.hint')}</span>
            </div>
            <Switch
              label={t('daily.prefsSync.label')}
              checked={settings.syncPrefs}
              onChange={(syncPrefs) =>
                void services.updateSettings({ syncPrefs, prefsUpdatedAt: Date.now() })
              }
            />
          </div>
          <SyncCodes key={sync.vaultId} busy={busy} run={run} />
          {devices && (
            <div className="settings-block">
              <span className="settings-label">{t('sync.devices')}</span>
              <ul className="device-list">
                {devices.devices.map((device) => (
                  <li key={device.id} data-revoked={device.revoked || undefined}>
                    <Laptop size={14} aria-hidden="true" />
                    <span>
                      {device.name}
                      {device.id === devices.self ? ` · ${t('sync.thisDevice')}` : ''}
                      {device.revoked ? ` · ${t('sync.revoked')}` : ''}
                    </span>
                    <time>{formatRelative(t.locale, device.lastSeen)}</time>
                    {device.id !== devices.self && !device.revoked && (
                      <Button
                        size="sm"
                        variant="danger-ghost"
                        disabled={busy}
                        onClick={() => void run(() => sync.revoke(device.id))}
                      >
                        {t('sync.revoke')}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              <span className="ui-hint">{t('sync.revokeHint')}</span>
            </div>
          )}
          <div className="settings-block">
            <span className="settings-label">{t('sync.rotate')}</span>
            <span className="ui-hint">{t('sync.rotateHint')}</span>
            <div className="settings-actions">
              {rotating ? (
                <>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await sync.rotate();
                        setRotating(false);
                        useUi.getState().toast({ message: t('sync.rotated'), tone: 'success' });
                      })
                    }
                  >
                    {t('sync.rotateConfirm')}
                  </Button>
                  <Button size="sm" disabled={busy} onClick={() => setRotating(false)}>
                    {t('common.cancel')}
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  variant="danger-ghost"
                  disabled={busy}
                  onClick={() => setRotating(true)}
                >
                  {t('sync.rotate')}
                </Button>
              )}
            </div>
          </div>
          <details className="sync-details">
            <summary>{t('sync.connectionOptions')}</summary>
            <div className="settings-block">
              <p className="ui-hint">{t('sync.disconnectHint')}</p>
              <div className="settings-actions">
                <Button
                  variant="ghost"
                  disabled={busy}
                  icon={<Unplug size={13} aria-hidden="true" />}
                  onClick={() => setConfirming('disconnect')}
                >
                  {t('sync.disconnect')}
                </Button>
                <Button
                  variant="danger-ghost"
                  disabled={busy}
                  icon={<Trash2 size={13} aria-hidden="true" />}
                  onClick={() => setConfirming('deleteRemote')}
                >
                  {t('sync.deleteRemote')}
                </Button>
              </div>
              {confirming && (
                <div className="sync-confirm">
                  <p>
                    {t(
                      confirming === 'deleteRemote'
                        ? 'sync.deleteRemoteHint'
                        : 'sync.disconnectHint',
                    )}
                  </p>
                  <div className="settings-actions">
                    <Button
                      variant="danger"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          if (confirming === 'deleteRemote') await sync.deleteRemote();
                          else await sync.forget();
                          setConfirming(null);
                        })
                      }
                    >
                      {t(
                        confirming === 'deleteRemote'
                          ? 'sync.deleteRemoteConfirm'
                          : 'sync.disconnectConfirm',
                      )}
                    </Button>
                    <Button disabled={busy} onClick={() => setConfirming(null)}>
                      {t('common.cancel')}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </details>
        </>
      )}
      <details className="sync-details">
        <summary>{t('sync.privacyTitle')}</summary>
        <p className="ui-hint">{t('sync.privacyBody')}</p>
      </details>
      {error && (
        <span className="ui-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
