import {
  type AccountSummary,
  type PlansResponse,
  type PublicPlan,
  type SessionInfo,
} from '@omnory/api-client';
import { Button, Callout } from '@omnory/ui';
import { CreditCard, Download, LogOut, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useServices } from '../../app/services';
import { formatBytes, formatDateTime, formatRelative, useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { CloudStorageSettings } from './CloudStorageSettings';
import { SharedInbox } from '../sharing/SharedInbox';
import { ProfileSettings } from './ProfileSettings';
import { PasskeySettings } from './PasskeySettings';
import { RegionSettings } from './RegionSettings';
import { BenefitsCard } from '../plans/BenefitsCard';

import { SignIn } from './SignIn';
import { Avatar } from './avatar';
import { accountError, LegalLinks } from './account-utils';
export { SignIn } from './SignIn';
export { accountError, LegalLinks } from './account-utils';

type T = ReturnType<typeof useT>;
const UNLIMITED = Number.MAX_SAFE_INTEGER;

export function useAccountState() {
  const { account } = useServices();
  return useSyncExternalStore(account.subscribe, account.getState);
}

function limitText(t: T, bytes: number): string {
  return bytes >= UNLIMITED ? t('account.unlimited') : formatBytes(t.locale, bytes);
}

function seatsText(t: T, limits: { devices: number; people?: number }): string {
  return limits.people === undefined
    ? t('account.devicesLimit', { count: limits.devices })
    : t('account.peopleLimit', { people: limits.people, count: limits.devices });
}

function PlanSummary({ account }: { account: AccountSummary }) {
  const t = useT();
  const { plan, usage, subscription } = account;
  const limited = plan.limits.storageBytes < UNLIMITED;
  return (
    <section className="settings-block account-plan" aria-labelledby="account-plan-title">
      <span className="settings-label" id="account-plan-title">
        {t('account.plan')}: <strong data-testid="account-plan">{plan.name}</strong>
      </span>
      <div className="account-usage">
        <span>{t('account.storage')}</span>
        <span data-testid="account-usage">
          {t('account.storageValue', {
            used: formatBytes(t.locale, usage.usedBytes),
            limit: limitText(t, plan.limits.storageBytes),
          })}
        </span>
        {limited && (
          <meter
            min={0}
            max={plan.limits.storageBytes}
            high={plan.limits.storageBytes * 0.9}
            value={Math.min(usage.usedBytes, plan.limits.storageBytes)}
            aria-label={t('account.storage')}
          />
        )}
      </div>
      <ul className="account-limits">
        <li>{seatsText(t, plan.limits)}</li>
        <li>{t('account.fileLimit', { size: limitText(t, plan.limits.fileBytes) })}</li>
        <li>{t('account.retention', { days: plan.limits.retentionDays })}</li>
      </ul>
      {subscription && (
        <p className="ui-hint">
          {t('account.subscription', { status: t(`account.statuses.${subscription.status}`) })}
          {subscription.currentPeriodEnd && subscription.status === 'active'
            ? ` · ${t('account.renews', { date: formatDateTime(t.locale, subscription.currentPeriodEnd) })}`
            : ''}
        </p>
      )}
      {subscription?.status === 'past_due' && (
        <Callout tone="warning">{t('account.pastDue')}</Callout>
      )}
    </section>
  );
}

function Plans({ account }: { account: AccountSummary }) {
  const t = useT();
  const services = useServices();
  const [plans, setPlans] = useState<PlansResponse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void services.account
      .plans()
      .then(setPlans)
      .catch(() => setPlans(null));
  }, [services]);
  if (!plans?.enabled || !account.billing.enabled) return null;
  const go = async (id: string, fn: () => Promise<void>) => {
    setBusy(id);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(accountError(t, e));
      setBusy(null);
    }
  };
  return (
    <section className="settings-block" aria-labelledby="account-plans-title">
      <span className="settings-label" id="account-plans-title">
        {t('account.plans')}
      </span>
      <ul className="plan-list">
        {plans.plans.map((plan: PublicPlan) => {
          const current = plan.id === account.plan.id;
          return (
            <li key={plan.id} data-current={current || undefined}>
              <div>
                <strong>{plan.name}</strong>
                {plan.priceLabel && <span className="badge">{plan.priceLabel}</span>}
                <span className="ui-hint">
                  {limitText(t, plan.limits.storageBytes)} · {seatsText(t, plan.limits)}
                </span>
              </div>
              {current ? (
                <span className="badge">{t('account.current')}</span>
              ) : plan.purchasable ? (
                <Button
                  size="sm"
                  variant="primary"
                  disabled={busy !== null}
                  icon={<CreditCard size={13} aria-hidden="true" />}
                  onClick={() => void go(plan.id, () => services.account.checkout(plan.id))}
                >
                  {t('account.upgrade', { plan: plan.name })}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {error && (
        <span className="ui-error" role="alert">
          {error}
        </span>
      )}
      {account.subscription && account.subscription.provider === account.billing.provider && (
        <div className="settings-actions">
          <Button
            disabled={busy !== null}
            onClick={() => void go('portal', () => services.account.portal())}
          >
            {t('account.manage')}
          </Button>
        </div>
      )}
    </section>
  );
}

function Sessions({ onError }: { onError: (message: string) => void }) {
  const t = useT();
  const { account } = useServices();
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const load = useCallback(() => {
    void account
      .sessions()
      .then((r) => setSessions(r.sessions))
      .catch(() => setSessions(null));
  }, [account]);
  useEffect(load, [load]);
  if (!sessions) return null;
  return (
    <section className="settings-block" aria-labelledby="account-sessions-title">
      <span className="settings-label" id="account-sessions-title">
        {t('account.sessions')}
      </span>
      <ul className="device-list" data-testid="account-sessions">
        {sessions.map((s) => (
          <li key={`${s.createdAt}-${s.lastUsedAt}`}>
            <span>
              {s.label}
              {s.current ? ` · ${t('account.thisSession')}` : ''}
            </span>
            <time>{t('account.lastUsed', { when: formatRelative(t.locale, s.lastUsedAt) })}</time>
          </li>
        ))}
      </ul>
      {sessions.length > 1 && (
        <div className="settings-actions">
          <Button
            size="sm"
            variant="danger-ghost"
            onClick={() =>
              void account
                .revokeOtherSessions()
                .then(({ revoked }) => {
                  useUi.getState().toast({
                    message: t('account.revokedOthers', { count: revoked }),
                    tone: 'success',
                  });
                  load();
                })
                .catch((e: unknown) => onError(accountError(t, e)))
            }
          >
            {t('account.revokeOthers')}
          </Button>
        </div>
      )}
    </section>
  );
}

function TwoFactor({
  account,
  onError,
}: {
  account: AccountSummary;
  onError: (message: string) => void;
}) {
  const t = useT();
  const services = useServices();
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState('');
  const [disabling, setDisabling] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      onError(accountError(t, e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="settings-block" aria-labelledby="account-mfa-title">
      <span className="settings-label" id="account-mfa-title">
        {t('account.mfa.title')}
      </span>
      <span className="ui-hint" data-testid="mfa-status">
        {account.mfa.enabled
          ? t('account.mfa.on', { count: account.mfa.recoveryCodesLeft })
          : t('account.mfa.off')}
      </span>
      {codes ? (
        <div className="account-mfa">
          <Callout tone="warning">
            <strong>{t('account.mfa.recoveryTitle')}</strong>
            <br />
            {t('account.mfa.recoveryHint')}
          </Callout>
          <ul className="recovery-codes" data-testid="mfa-recovery-codes">
            {codes.map((c) => (
              <li key={c}>
                <code>{c}</code>
              </li>
            ))}
          </ul>
          <div className="settings-actions">
            <Button size="sm" onClick={() => void navigator.clipboard?.writeText(codes.join('\n'))}>
              {t('common.copy')}
            </Button>
            <Button size="sm" variant="primary" onClick={() => setCodes(null)}>
              {t('account.mfa.saved')}
            </Button>
          </div>
        </div>
      ) : setup ? (
        <form
          className="account-mfa"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const result = await services.account.mfaEnable(code.trim());
              setSetup(null);
              setCode('');
              setCodes(result.recoveryCodes);
              useUi.getState().toast({ message: t('account.mfa.enabled'), tone: 'success' });
            });
          }}
        >
          <span className="ui-hint">{t('account.mfa.setupHint')}</span>
          <label className="ui-field">
            <span className="ui-label">{t('account.mfa.secret')}</span>
            <code className="pairing-code" data-testid="mfa-secret">
              {setup.secret.replace(/(.{4})/g, '$1 ').trim()}
            </code>
          </label>
          <a className="link-button" href={setup.uri}>
            {t('account.mfa.openApp')}
          </a>
          <label className="ui-field">
            <span className="ui-label">{t('account.mfa.code')}</span>
            <input
              className="ui-input account-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              required
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            />
          </label>
          <div className="settings-actions">
            <Button type="submit" variant="primary" disabled={busy}>
              {t('account.mfa.confirm')}
            </Button>
            <Button variant="ghost" onClick={() => setSetup(null)}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      ) : account.mfa.enabled ? (
        disabling ? (
          <form
            className="account-mfa"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await services.account.mfaDisable(code.trim());
                setDisabling(false);
                setCode('');
                useUi.getState().toast({ message: t('account.mfa.disabled'), tone: 'success' });
              });
            }}
          >
            <label className="ui-field">
              <span className="ui-label">{t('account.mfa.disableCode')}</span>
              <input
                className="ui-input account-code"
                autoComplete="one-time-code"
                maxLength={16}
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            <div className="settings-actions">
              <Button type="submit" variant="danger" disabled={busy}>
                {t('account.mfa.disable')}
              </Button>
              <Button variant="ghost" onClick={() => setDisabling(false)}>
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : (
          <div className="settings-actions">
            <Button size="sm" variant="danger-ghost" onClick={() => setDisabling(true)}>
              {t('account.mfa.disable')}
            </Button>
          </div>
        )
      ) : (
        <div className="settings-actions">
          <Button
            size="sm"
            disabled={busy}
            onClick={() => void run(async () => setSetup(await services.account.mfaSetup()))}
          >
            {t('account.mfa.enable')}
          </Button>
        </div>
      )}
    </section>
  );
}

function DataRights({
  account,
  onError,
}: {
  account: AccountSummary;
  onError: (message: string) => void;
}) {
  const t = useT();
  const services = useServices();
  const [confirming, setConfirming] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      onError(accountError(t, e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="settings-block" aria-labelledby="account-data-title">
      <span className="settings-label" id="account-data-title">
        {t('account.data')}
      </span>
      <span className="ui-hint">{t('account.exportHint')}</span>
      <div className="settings-actions">
        <Button
          disabled={busy}
          icon={<Download size={13} aria-hidden="true" />}
          onClick={() =>
            void run(async () => {
              if ((await services.account.exportData()) === 'saved')
                useUi.getState().toast({ message: t('account.exported'), tone: 'success' });
            })
          }
        >
          {t('account.export')}
        </Button>
        <Button
          variant="danger-ghost"
          icon={<Trash2 size={13} aria-hidden="true" />}
          aria-expanded={confirming}
          onClick={() => setConfirming(!confirming)}
        >
          {t('account.delete')}
        </Button>
      </div>
      {confirming && (
        <div className="account-delete">
          <Callout tone="danger">{t('account.deleteHint')}</Callout>
          <label className="ui-field">
            <span className="ui-label">{t('account.deleteConfirm', { email: account.email })}</span>
            <input
              className="ui-input"
              type="email"
              autoComplete="off"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </label>
          <div className="settings-actions">
            <Button
              variant="danger"
              disabled={busy || confirm.trim().toLowerCase() !== account.email}
              onClick={() =>
                void run(async () => {
                  await services.account.deleteAccount(confirm.trim().toLowerCase());
                  useUi.getState().toast({ message: t('account.deleted'), tone: 'success' });
                })
              }
            >
              {t('account.deleteAction')}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

export function AccountPanel() {
  const t = useT();
  const services = useServices();
  const state = useAccountState();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void services.account.refresh();
  }, [services]);

  if (!services.account.available) return <Callout>{t('account.unavailable')}</Callout>;
  if (state.phase === 'signed-out') return <SignIn />;
  const account = state.phase === 'signed-in' || state.phase === 'offline' ? state.account : null;
  return (
    <div className="account-panel">
      <div className="settings-row">
        <span className="account-identity">
          <Avatar
            value={account?.profile?.avatar}
            name={account?.profile?.name}
            fallbackKey={state.email}
            className="account-avatar-small"
          />
          {account?.profile?.name && <strong>{account.profile.name}</strong>}
          {t('account.signedInAs', { email: state.email })}
        </span>
        <Button
          size="sm"
          variant="ghost"
          icon={<LogOut size={13} aria-hidden="true" />}
          onClick={() => void services.account.logout()}
        >
          {t('account.logout')}
        </Button>
      </div>
      {state.phase === 'offline' && <Callout tone="warning">{t('account.offline')}</Callout>}
      <BenefitsCard signedIn />
      {account && (
        <>
          <SharedInbox />
          <ProfileSettings account={account} offline={state.phase === 'offline'} />
          <RegionSettings offline={state.phase === 'offline'} />
          <CloudStorageSettings account={account} offline={state.phase === 'offline'} />
          <PlanSummary account={account} />
          <Plans account={account} />
          <TwoFactor account={account} onError={setError} />
          <PasskeySettings onError={setError} />
          <Sessions onError={setError} />
          <DataRights account={account} onError={setError} />
          <LegalLinks />
        </>
      )}
      {error && (
        <span className="ui-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
