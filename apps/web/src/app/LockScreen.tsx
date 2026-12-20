import { Button } from '@omnory/ui';
import { KeyRound } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import { useT } from '../i18n';
import { LogoMark } from './Logo';

export function LockScreen({
  onUnlock,
  onKeychain,
  canRemember = false,
  hasRecovery,
  icon,
  reason,
}: {
  onUnlock: (secret: string, via: 'password' | 'recovery', remember: boolean) => Promise<boolean>;
  onKeychain?: () => Promise<boolean>;
  canRemember?: boolean;
  hasRecovery: boolean;
  icon: ReactNode;
  reason?: 'idle';
}) {
  const t = useT();
  const [via, setVia] = useState<'password' | 'recovery'>('password');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [remember, setRemember] = useState(false);
  const [keychainMissing, setKeychainMissing] = useState(false);
  const inputId = useId();
  const errorId = useId();

  const submit = async () => {
    if (!secret || busy) return;
    setBusy(true);
    setError(false);
    const ok = await onUnlock(secret, via, remember).catch(() => false);
    if (!ok) {
      const next = attempts + 1;
      setAttempts(next);
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(4000, 250 * 2 ** Math.max(0, next - 2))),
      );
      setError(true);
      setBusy(false);
    }
  };

  return (
    <main className="center-screen lock-screen">
      <form
        className="center-card"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="lock-brand">
          <LogoMark size={28} />
          <span className="lock-chip">
            {icon}
            {t('vault.encryptedChip')}
          </span>
        </div>
        <h1>{reason === 'idle' ? t('vault.autoLocked') : t('vault.lockedTitle')}</h1>
        <p>{t('vault.lockedBody')}</p>
        <div className="ui-field">
          <label htmlFor={inputId}>
            {via === 'password' ? t('vault.password') : t('vault.recovery')}
          </label>
          <input
            id={inputId}
            className="ui-input"
            type={via === 'password' ? 'password' : 'text'}
            autoComplete={via === 'password' ? 'current-password' : 'off'}
            autoCapitalize="off"
            spellCheck={false}
            autoFocus
            value={secret}
            aria-invalid={error}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => setSecret(event.target.value)}
            placeholder={via === 'recovery' ? 'XXXX-XXXX-XXXX-…' : undefined}
          />
          {error && (
            <span id={errorId} className="ui-error" role="alert">
              {t('vault.wrong')}
            </span>
          )}
        </div>
        {canRemember && (
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
            />
            {t('vault.rememberDevice')}
          </label>
        )}
        <Button type="submit" variant="primary" disabled={busy || secret.length === 0}>
          {busy ? t('vault.unlocking') : t('vault.unlock')}
        </Button>
        {onKeychain && (
          <Button
            disabled={busy}
            icon={<KeyRound size={15} aria-hidden="true" />}
            onClick={async () => {
              setBusy(true);
              setKeychainMissing(false);
              const ok = await onKeychain().catch(() => false);
              if (!ok) {
                setKeychainMissing(true);
                setBusy(false);
              }
            }}
          >
            {t('vault.unlockKeychain')}
          </Button>
        )}
        {keychainMissing && (
          <span className="ui-hint" role="status">
            {t('vault.keychainMissing')}
          </span>
        )}
        {hasRecovery && (
          <button
            type="button"
            className="link-button"
            onClick={() => {
              setVia(via === 'password' ? 'recovery' : 'password');
              setSecret('');
              setError(false);
            }}
          >
            {via === 'password' ? t('vault.useRecovery') : t('vault.usePassword')}
          </button>
        )}
        <p className="muted small">{t('vault.lossWarning')}</p>
      </form>
    </main>
  );
}
