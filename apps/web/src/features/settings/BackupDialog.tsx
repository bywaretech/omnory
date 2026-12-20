import { createBackup } from '@omnory/transform';
import { Button, Callout, Dialog, Progress } from '@omnory/ui';
import { useEffect, useRef, useState } from 'react';
import { useServices } from '../../app/services';
import { errorText, tr } from '../../app/tr';
import { MIN_PASSWORD } from '../../app/vault';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { collectWorkspaceBackup, lockedBackupSpaces } from './workspace-backup';
import type { SpaceEntry } from '@omnory/domain';
import { collectBackup } from './restore';

export default function BackupDialog() {
  const t = useT();
  const services = useServices();
  const [encrypt, setEncrypt] = useState(true);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [allSpaces, setAllSpaces] = useState(false);
  const [locked, setLocked] = useState<SpaceEntry[]>([]);
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [scopeError, setScopeError] = useState(false);
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const close = () => useUi.getState().closeDialog();
  const valid =
    (!encrypt || (password.length >= MIN_PASSWORD && password === confirm)) &&
    (!allSpaces || locked.every((space) => Boolean(secrets[space.id])));

  const run = async () => {
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    try {
      const { data, gaps } = allSpaces
        ? await collectWorkspaceBackup(services, secrets, abort.signal)
        : await collectBackup(services, abort.signal);
      const bytes = await createBackup(data, {
        password: encrypt ? password : undefined,
        signal: abort.signal,
      });
      if (services.isClosed || abort.signal.aborted)
        throw new DOMException('aborted', 'AbortError');
      const date = new Date().toISOString().slice(0, 10);
      const outcome = await services.platform.saveFile({
        suggestedName: `omnory-backup-${date}.omnory`,
        mime: 'application/octet-stream',
        data: bytes,
      });
      close();
      const skipped = gaps.assets + gaps.records;
      useUi
        .getState()
        .toast(
          outcome !== 'saved'
            ? { message: tr('export.cancelled') }
            : skipped
              ? { message: tr('backup.partial', { count: skipped }), tone: 'warning' }
              : { message: tr('backup.created'), tone: 'success' },
        );
    } catch (error) {
      setBusy(false);
      if ((error as DOMException).name !== 'AbortError')
        useUi.getState().toast({
          message: errorText(error),
          tone: 'danger',
        });
    }
  };

  return (
    <Dialog
      open
      onClose={() => (busy ? controller.current?.abort() : close())}
      title={t('backup.createTitle')}
      description={t('settings.backupBody')}
      footer={
        busy ? (
          <>
            <div className="export-progress">
              <Progress value={null} label={t('backup.creating')} />
            </div>
            <Button onClick={() => controller.current?.abort()}>{t('common.cancel')}</Button>
          </>
        ) : (
          <>
            <Button onClick={close}>{t('common.cancel')}</Button>
            <Button variant="primary" disabled={!valid} onClick={() => void run()}>
              {t('settings.createBackup').replace('…', '')}
            </Button>
          </>
        )
      }
    >
      <div className="ui-dialog-body form-stack">
        {services.mode.spaces && (
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={allSpaces}
              onChange={async (e) => {
                const on = e.target.checked;
                setScopeError(false);
                if (!on) {
                  setAllSpaces(false);
                  setLocked([]);
                  setSecrets({});
                  return;
                }
                setAllSpaces(true);
                setBusy(true);
                try {
                  setLocked(await lockedBackupSpaces(services));
                  setAllSpaces(true);
                } catch {
                  setAllSpaces(false);
                  setScopeError(true);
                } finally {
                  setBusy(false);
                }
              }}
            />
            {t('spaces.backupAll')}
          </label>
        )}
        {allSpaces && <p className="ui-hint">{t('spaces.backupHint')}</p>}
        {locked.map((space) => (
          <label className="ui-field" key={space.id}>
            <span className="ui-label">
              {t('spaces.unlockForBackup', { name: space.name || t('topbar.defaultSpace') })}
            </span>
            <input
              className="ui-input"
              type="password"
              autoComplete="off"
              value={secrets[space.id] ?? ''}
              onChange={(e) => setSecrets({ ...secrets, [space.id]: e.target.value })}
            />
          </label>
        ))}
        {scopeError && <Callout tone="warning">{t('spaces.failed')}</Callout>}

        <label className="checkbox-row">
          <input type="checkbox" checked={encrypt} onChange={(e) => setEncrypt(e.target.checked)} />
          {t('backup.encrypt')}
        </label>
        {encrypt ? (
          <>
            <label className="ui-field">
              <span className="ui-label">{t('vault.password')}</span>
              <input
                className="ui-input"
                type="password"
                autoComplete="new-password"
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              {password.length > 0 && password.length < MIN_PASSWORD && (
                <span className="ui-error">{t('vault.tooShort')}</span>
              )}
            </label>
            <label className="ui-field">
              <span className="ui-label">{t('vault.confirmPassword')}</span>
              <input
                className="ui-input"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
              {confirm.length > 0 && password !== confirm && (
                <span className="ui-error">{t('vault.mismatch')}</span>
              )}
            </label>
          </>
        ) : (
          <Callout tone="warning">{t('backup.plainWarning')}</Callout>
        )}
      </div>
    </Dialog>
  );
}
