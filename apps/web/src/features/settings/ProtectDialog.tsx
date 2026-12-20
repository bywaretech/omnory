import { Button, Callout, Dialog } from '@omnory/ui';
import { Check, Copy, KeyRound } from 'lucide-react';
import { useState } from 'react';
import { useServices } from '../../app/services';
import { errorText, tr } from '../../app/tr';
import { changePassword, disableProtection, enableProtection, MIN_PASSWORD } from '../../app/vault';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';

export default function ProtectDialog({ mode }: { mode: 'enable' | 'disable' | 'change' }) {
  const t = useT();
  const services = useServices();
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [withRecovery, setWithRecovery] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recovery, setRecovery] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const close = () => useUi.getState().closeDialog();

  const needsNew = mode !== 'disable';
  const valid =
    (!needsNew || (password.length >= MIN_PASSWORD && password === confirm)) &&
    (mode === 'enable' || current.length > 0);

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (mode === 'enable') {
        const code = await enableProtection(services, password, withRecovery);
        if (code) {
          setRecovery(code);
          setBusy(false);
          return;
        }
        useUi.getState().toast({ message: tr('vault.enabled'), tone: 'success' });
        close();
      } else if (mode === 'disable') {
        if (!(await disableProtection(services, current))) {
          setError(tr('vault.wrong'));
          setBusy(false);
          return;
        }
        useUi.getState().toast({ message: tr('vault.disabled') });
        close();
      } else {
        if (!(await changePassword(services, current, password))) {
          setError(tr('vault.wrong'));
          setBusy(false);
          return;
        }
        useUi.getState().toast({ message: tr('vault.changed'), tone: 'success' });
        close();
      }
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  if (recovery) {
    return (
      <Dialog
        open
        onClose={() => undefined}
        title={t('vault.recoveryTitle')}
        description={t('vault.recoveryBody')}
        footer={
          <Button
            variant="primary"
            onClick={() => {
              useUi.getState().toast({ message: tr('vault.enabled'), tone: 'success' });
              close();
            }}
          >
            {t('vault.recoverySaved')}
          </Button>
        }
      >
        <div className="ui-dialog-body">
          <div className="recovery-code">
            <KeyRound size={16} aria-hidden="true" />
            <code aria-label={t('vault.recovery')}>{recovery}</code>
            <Button
              size="sm"
              icon={
                copied ? (
                  <Check size={13} aria-hidden="true" />
                ) : (
                  <Copy size={13} aria-hidden="true" />
                )
              }
              onClick={() =>
                void navigator.clipboard?.writeText(recovery).then(() => setCopied(true))
              }
            >
              {copied ? t('common.copied') : t('common.copy')}
            </Button>
          </div>
          <Callout tone="warning">{t('vault.lossWarning')}</Callout>
        </div>
      </Dialog>
    );
  }

  const title =
    mode === 'enable'
      ? t('vault.protectTitle')
      : mode === 'disable'
        ? t('vault.disableTitle')
        : t('vault.changeTitle');
  const body =
    mode === 'enable'
      ? t('vault.protectBody')
      : mode === 'disable'
        ? t('vault.disableBody')
        : undefined;
  const mismatch = needsNew && confirm.length > 0 && password !== confirm;
  const short = needsNew && password.length > 0 && password.length < MIN_PASSWORD;

  return (
    <Dialog
      open
      onClose={() => !busy && close()}
      title={title}
      description={body}
      footer={
        <>
          <Button onClick={close} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={mode === 'disable' ? 'danger' : 'primary'}
            disabled={!valid || busy}
            onClick={() => void submit()}
          >
            {busy ? t('vault.working') : t('common.confirm')}
          </Button>
        </>
      }
    >
      <form
        className="ui-dialog-body form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {mode !== 'enable' && (
          <label className="ui-field">
            <span className="ui-label">{t('vault.password')}</span>
            <input
              className="ui-input"
              type="password"
              autoComplete="current-password"
              autoFocus
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </label>
        )}
        {needsNew && (
          <>
            <label className="ui-field">
              <span className="ui-label">{t('vault.newPassword')}</span>
              <input
                className="ui-input"
                type="password"
                autoComplete="new-password"
                autoFocus={mode === 'enable'}
                value={password}
                aria-invalid={short}
                onChange={(e) => setPassword(e.target.value)}
              />
              {short && <span className="ui-error">{t('vault.tooShort')}</span>}
            </label>
            <label className="ui-field">
              <span className="ui-label">{t('vault.confirmPassword')}</span>
              <input
                className="ui-input"
                type="password"
                autoComplete="new-password"
                value={confirm}
                aria-invalid={mismatch}
                onChange={(e) => setConfirm(e.target.value)}
              />
              {mismatch && <span className="ui-error">{t('vault.mismatch')}</span>}
            </label>
          </>
        )}
        {mode === 'enable' && (
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={withRecovery}
              onChange={(e) => setWithRecovery(e.target.checked)}
            />
            {t('vault.withRecovery')}
          </label>
        )}
        {mode !== 'disable' && <Callout tone="warning">{t('vault.lossWarning')}</Callout>}
        {error && (
          <span className="ui-error" role="alert">
            {error}
          </span>
        )}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
