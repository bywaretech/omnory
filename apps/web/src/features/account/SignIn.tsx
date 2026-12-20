import { Button } from '@omnory/ui';
import { ArrowRight, Fingerprint, Mail, ShieldCheck, Shuffle } from 'lucide-react';
import { useId, useState } from 'react';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';
import { BenefitsCard } from '../plans/BenefitsCard';
import { deviceLabel } from '../sync/controller';
import { accountError, LegalLinks } from './account-utils';
import { Avatar, formatAvatar, parseAvatar, randomAvatar } from './avatar';

export function SignIn() {
  const t = useT(),
    { account } = useServices(),
    id = useId();
  const [creating, setCreating] = useState(false),
    [email, setEmail] = useState(''),
    [profile, setProfile] = useState(() => ({ name: '', avatar: formatAvatar(randomAvatar()) }));
  const [sent, setSent] = useState(false),
    [code, setCode] = useState(''),
    [mfa, setMfa] = useState(false),
    [second, setSecond] = useState('');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(accountError(t, e));
    } finally {
      setBusy(false);
    }
  };
  const mode = creating ? 'signup' : 'signin';
  return (
    <div className="account-access">
      {!sent && (
        <div className="account-auth-tabs" role="tablist" aria-label={t('account.auth.choose')}>
          {(['signin', 'signup'] as const).map((value) => (
            <button
              key={value}
              id={`${id}-${value}`}
              type="button"
              role="tab"
              aria-selected={mode === value}
              aria-controls={`${id}-panel`}
              tabIndex={mode === value ? 0 : -1}
              disabled={busy}
              onClick={() => {
                setCreating(value === 'signup');
                setError(null);
              }}
              onKeyDown={(e) => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
                e.preventDefault();
                const next =
                  e.key === 'Home'
                    ? 'signin'
                    : e.key === 'End'
                      ? 'signup'
                      : mode === 'signin'
                        ? 'signup'
                        : 'signin';
                setCreating(next === 'signup');
                setError(null);
                document.getElementById(`${id}-${next}`)?.focus();
              }}
            >
              {t(value === 'signin' ? 'account.auth.signin' : 'account.auth.signup')}
            </button>
          ))}
        </div>
      )}
      <div
        id={`${id}-panel`}
        role={!sent ? 'tabpanel' : undefined}
        aria-labelledby={!sent ? `${id}-${mode}` : undefined}
        className="account-auth-panel"
      >
        <header className="account-auth-heading">
          <span className="account-auth-symbol" aria-hidden="true">
            {sent ? <ShieldCheck size={21} /> : <Mail size={21} />}
          </span>
          <div>
            <h3>
              {t(
                mfa
                  ? 'account.auth.mfaTitle'
                  : sent
                    ? 'account.auth.codeTitle'
                    : creating
                      ? 'account.auth.signupTitle'
                      : 'account.auth.signinTitle',
              )}
            </h3>
            <p className="ui-hint">
              {t(
                mfa
                  ? 'account.mfa.loginHint'
                  : sent
                    ? 'account.auth.codeHint'
                    : creating
                      ? 'account.auth.signupHint'
                      : 'account.auth.signinHint',
              )}
            </p>
          </div>
        </header>
        <form
          className="account-signin account-auth-form"
          aria-busy={busy}
          onSubmit={(e) => {
            e.preventDefault();
            if (busy) return;
            if (!sent && creating && !profile.name.trim()) {
              setError(t('account.errors.invalid_profile'));
              return;
            }
            if (!sent)
              void run(async () => {
                await account.requestCode(email.trim(), t.locale, mode);
                setSent(true);
              });
            else if (!mfa)
              void run(async () => {
                if (
                  (await account.verify(
                    email.trim(),
                    code,
                    deviceLabel(),
                    creating ? profile : undefined,
                  )) === 'mfa'
                )
                  setMfa(true);
              });
            else void run(() => account.completeMfa(second.trim()));
          }}
        >
          {!sent && creating && (
            <div className="signup-identity">
              <div className="signup-avatar">
                <Avatar
                  value={profile.avatar}
                  name={profile.name}
                  fallbackKey={email}
                  className="avatar-lg"
                />
                <button
                  type="button"
                  className="signup-avatar-shuffle"
                  aria-label={t('account.profile.shuffleAvatar')}
                  title={t('account.profile.shuffleAvatar')}
                  disabled={busy}
                  onClick={() =>
                    setProfile((p) => ({
                      ...p,
                      avatar: formatAvatar(randomAvatar(parseAvatar(p.avatar) ?? undefined)),
                    }))
                  }
                >
                  <Shuffle size={13} aria-hidden="true" />
                </button>
              </div>
              <div className="ui-field signup-name">
                <label className="ui-field">
                  <span className="ui-label">{t('account.profile.name')}</span>
                  <input
                    className="ui-input"
                    autoComplete="name"
                    required
                    maxLength={80}
                    placeholder={t('account.auth.namePlaceholder')}
                    aria-describedby={`${id}-avatar-hint`}
                    disabled={busy}
                    value={profile.name}
                    onChange={(e) => setProfile((p) => ({ ...p, name: e.target.value }))}
                  />
                </label>
                <span id={`${id}-avatar-hint`} className="ui-hint">
                  {t('account.auth.avatarHint')}
                </span>
              </div>
            </div>
          )}
          {!sent ? (
            <label className="ui-field">
              <span className="ui-label">{t('account.email')}</span>
              <input
                className="ui-input"
                type="email"
                autoComplete="email"
                inputMode="email"
                placeholder={t('account.auth.emailPlaceholder')}
                maxLength={254}
                required
                disabled={busy}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
          ) : mfa ? (
            <label className="ui-field">
              <span className="ui-label">{t('account.mfa.loginCode')}</span>
              <input
                className="ui-input account-code"
                autoComplete="one-time-code"
                maxLength={16}
                required
                autoFocus
                disabled={busy}
                value={second}
                onChange={(e) => setSecond(e.target.value)}
              />
            </label>
          ) : (
            <>
              <p className="account-code-recipient" role="status" id={`${id}-recipient`}>
                {t(creating ? 'account.codeSent' : 'account.codeSentSignin', {
                  email: email.trim(),
                })}
              </p>
              <label className="ui-field">
                <span className="ui-label">{t('account.code')}</span>
                <input
                  className="ui-input account-code account-otp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  autoFocus
                  aria-describedby={`${id}-recipient`}
                  disabled={busy}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                />
              </label>
            </>
          )}
          {error && (
            <span className="ui-error" role="alert">
              {error}
            </span>
          )}
          <Button
            type="submit"
            variant="primary"
            disabled={busy}
            icon={
              busy ? (
                <Mail size={15} aria-hidden="true" />
              ) : (
                <ArrowRight size={15} aria-hidden="true" />
              )
            }
          >
            {busy
              ? t('common.loading')
              : sent
                ? creating && !mfa
                  ? t('account.auth.signup')
                  : t('account.verify')
                : t('account.sendCode')}
          </Button>
          {!sent && !creating && account.passkeySupported() && (
            <Button
              disabled={busy}
              icon={<Fingerprint size={15} aria-hidden="true" />}
              onClick={() =>
                void run(async () => {
                  try {
                    await account.passkeyLogin(deviceLabel());
                  } catch (e) {
                    if ((e as Error).name === 'NotAllowedError') return;
                    throw e;
                  }
                })
              }
            >
              {t('account.passkey.signIn')}
            </Button>
          )}
          {!sent && (
            <p className="account-auth-note">
              <ShieldCheck size={13} aria-hidden="true" />
              {t('account.auth.passwordless')}
            </p>
          )}
          {sent && !mfa && (
            <div className="account-auth-secondary">
              <Button
                disabled={busy}
                variant="ghost"
                onClick={() => void run(() => account.requestCode(email.trim(), t.locale, mode))}
              >
                {t('account.resend')}
              </Button>
              <Button
                disabled={busy}
                variant="ghost"
                onClick={() => {
                  setSent(false);
                  setCode('');
                  setError(null);
                }}
              >
                {t('account.changeEmail')}
              </Button>
              {!creating && (
                <Button
                  disabled={busy}
                  variant="ghost"
                  onClick={() => {
                    setCreating(true);
                    setSent(false);
                    setCode('');
                    setError(null);
                  }}
                >
                  {t('account.auth.noAccount')}
                </Button>
              )}
            </div>
          )}
        </form>
        <LegalLinks />
      </div>
      {!sent && <BenefitsCard signedIn={false} />}
    </div>
  );
}
