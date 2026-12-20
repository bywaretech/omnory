import { unlockVault } from '../../app/vault';
import { useSpaceNavigation } from '../../app/space-context';
import { isLocalCopy, unwrapLocalCopy } from '@omnory/storage';
import { isDomainError } from '@omnory/domain';
import { type BackupInspection, isEncryptedBackup, readBackup } from '@omnory/transform';
import { Button, Callout, Dialog, Progress } from '@omnory/ui';
import { FileUp, ShieldCheck } from 'lucide-react';
import { useRef, useState } from 'react';
import { useServices } from '../../app/services';
import { errorText, tr } from '../../app/tr';
import { formatBytes, formatDateTime, useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { applyRestore, countConflicts } from './restore';

export default function RestoreDialog() {
  const t = useT();
  const services = useServices();
  const spaces = useSpaceNavigation();
  const input = useRef<HTMLInputElement>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [fileName, setFileName] = useState('');
  const [password, setPassword] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);
  const [inspection, setInspection] = useState<BackupInspection | null>(null);
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => useUi.getState().closeDialog();

  const inspect = async (data: Uint8Array, secret?: string) => {
    setBusy(true);
    setError(null);
    try {
      const localCopy = isLocalCopy(data);
      const inspected = await readBackup(await unwrapLocalCopy(data, secret), secret);
      setInspection({ ...inspected, encrypted: localCopy || inspected.encrypted });
      setNeedsPassword(false);
    } catch (e) {
      if (isDomainError(e, 'backup.passwordRequired')) setNeedsPassword(true);
      else if (isDomainError(e, 'vault.wrongPassword')) setError(tr('vault.wrong'));
      else if (isDomainError(e, 'backup.checksum'))
        setError(tr('errors.backupChecksum', { path: String(e.details?.['path'] ?? '') }));
      else if (isDomainError(e, 'backup.futureVersion')) setError(tr('errors.backupFuture'));
      else setError(tr('errors.backupInvalid'));
    } finally {
      setBusy(false);
    }
  };

  const totals = inspection
    ? [inspection.data, ...(inspection.data.workspaces?.map((s) => s.data) ?? [])].reduce(
        (sum, data) => ({
          blocks: sum.blocks + data.blocks.length,
          assets: sum.assets + data.assets.length,
          revisions: sum.revisions + data.revisions.length,
        }),
        { blocks: 0, assets: 0, revisions: 0 },
      )
    : { blocks: 0, assets: 0, revisions: 0 };
  const conflicts = inspection?.data.workspaces
    ? 0
    : inspection
      ? countConflicts(services, inspection.data)
      : 0;

  return (
    <Dialog
      open
      onClose={() => !busy && close()}
      title={t('backup.restoreTitle')}
      description={t('spaces.restoreHint')}
      size="md"
      footer={
        <>
          <Button onClick={close} disabled={busy}>
            {t('common.cancel')}
          </Button>
          {needsPassword && !inspection ? (
            <Button
              variant="primary"
              disabled={!password || busy}
              onClick={() => bytes && void inspect(bytes, password)}
            >
              {busy ? t('backup.reading') : t('common.continue')}
            </Button>
          ) : (
            <Button
              variant={mode === 'replace' ? 'danger' : 'primary'}
              disabled={!inspection || busy}
              onClick={async () => {
                if (!inspection) return;
                setBusy(true);
                try {
                  const ui = useUi.getState();
                  if (ui.editingId) {
                    const edited = services.store.getState().blocks.get(ui.editingId);
                    ui.stopEditing();
                    await services.revisions.end(edited);
                  }
                  if (inspection.data.workspaces) {
                    if (!spaces) throw new Error('workspace storage unavailable');
                    await services.persistence.requireSaved();
                    const entries = await spaces.manager.importBackups(
                      inspection.data,
                      inspection.encrypted ? password : undefined,
                      () => {
                        if (services.isClosed) throw new Error('vault locked');
                      },
                    );
                    if (services.isClosed) throw new Error('vault locked');
                    if (inspection.encrypted && password) {
                      const repo = await spaces.manager.repository(entries[0]!.id);
                      const keyring = (await repo.system()).keyring;
                      if (keyring) await unlockVault(repo, keyring, password, 'password');
                      if (services.isClosed) {
                        repo.lock();
                        throw new Error('vault locked');
                      }
                    }
                    await spaces.switchSpace(entries[0]!.id);
                    useUi.getState().toast({
                      message: tr('spaces.imported', { count: entries.length }),
                      tone: 'success',
                    });
                    return;
                  }
                  const count = await applyRestore(services, inspection.data, mode);
                  if (mode === 'replace') {
                    ui.clearSelection();
                    ui.setListFilter({ kind: null, trash: false, collection: null });
                    ui.setRevealReturn(null);
                  }
                  close();
                  useUi.getState().toast({
                    message: count === 0 ? tr('backup.unchanged') : tr('backup.done', { count }),
                    tone: 'success',
                  });
                } catch (e) {
                  setBusy(false);
                  setError(errorText(e));
                }
              }}
            >
              {busy ? t('backup.applying') : t('backup.apply')}
            </Button>
          )}
        </>
      }
    >
      <div className="ui-dialog-body form-stack">
        <input
          ref={input}
          type="file"
          accept=".omnory,application/zip,application/octet-stream"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            const data = new Uint8Array(await file.arrayBuffer());
            setFileName(file.name);
            setBytes(data);
            setInspection(null);
            setPassword('');
            if (isEncryptedBackup(data) || isLocalCopy(data)) setNeedsPassword(true);
            else void inspect(data);
          }}
        />
        <Button
          icon={<FileUp size={15} aria-hidden="true" />}
          onClick={() => input.current?.click()}
          disabled={busy}
        >
          {fileName || t('backup.choose')}
        </Button>
        {needsPassword && !inspection && (
          <label className="ui-field">
            <span className="ui-label">{t('backup.needsPassword')}</span>
            <input
              className="ui-input"
              type="password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && bytes && password) void inspect(bytes, password);
              }}
            />
          </label>
        )}
        {busy && <Progress value={null} label={t('backup.reading')} />}
        {error && <Callout tone="danger">{error}</Callout>}
        {inspection && (
          <>
            <h3 className="restore-heading">{t('backup.summary')}</h3>
            <dl className="inspector-list">
              <div className="inspector-row">
                <dt>{t('backup.createdAt')}</dt>
                <dd>
                  {formatDateTime(
                    t.locale,
                    Date.parse(inspection.manifest.createdAt) || Date.now(),
                  )}
                </dd>
              </div>
              <div className="inspector-row">
                <dt>{t('backup.version')}</dt>
                <dd>
                  v{inspection.manifest.formatVersion} · schema v{inspection.manifest.schemaVersion}
                </dd>
              </div>
              <div className="inspector-row">
                <dt>{t('backup.contents')}</dt>
                <dd>
                  {t('backup.contentsValue', {
                    blocks: totals.blocks,
                    assets: totals.assets,
                    revisions: totals.revisions,
                  })}
                </dd>
              </div>
              <div className="inspector-row">
                <dt>{t('backup.size')}</dt>
                <dd>{formatBytes(t.locale, inspection.totalBytes)}</dd>
              </div>
            </dl>
            <Callout tone="success" icon={<ShieldCheck size={15} />}>
              {t('backup.checksums')} ·{' '}
              {conflicts > 0
                ? t('backup.conflicts', { count: conflicts })
                : t('backup.noConflicts')}
            </Callout>
            {inspection.data.workspaces ? (
              <Callout>
                {t('spaces.restoreBundle', { count: inspection.data.workspaces.length + 1 })}
                {inspection.encrypted && (
                  <>
                    <br />
                    {t('spaces.importProtection')}
                  </>
                )}
              </Callout>
            ) : (
              <>
                <fieldset className="radio-stack">
                  <legend className="ui-label">{t('backup.mode')}</legend>
                  <label className="checkbox-row">
                    <input
                      type="radio"
                      name="mode"
                      checked={mode === 'merge'}
                      onChange={() => setMode('merge')}
                    />
                    {t('backup.merge')}
                  </label>
                  <label className="checkbox-row">
                    <input
                      type="radio"
                      name="mode"
                      checked={mode === 'replace'}
                      onChange={() => setMode('replace')}
                    />
                    {t('backup.replace')}
                  </label>
                </fieldset>
                {mode === 'replace' && (
                  <Callout tone="warning">{t('backup.replaceWarning')}</Callout>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
