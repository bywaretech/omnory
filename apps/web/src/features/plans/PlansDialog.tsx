import type { PlansResponse, PublicPlan } from '@omnory/api-client';
import type { Tier } from '@omnory/domain';
import { Button, Dialog } from '@omnory/ui';
import {
  Check,
  Cloud,
  Crown,
  HardDrive,
  Minus,
  Play,
  RotateCcw,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useServices } from '../../app/services';
import { formatBytes, useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { useAccountState } from '../account/AccountPanel';
import { type DemoId, FeatureDemo } from './FeatureDemo';
import { tierOf } from './tier';

type Group = 'everyday' | 'knowledge' | 'safety' | 'tools';

interface Row {
  id: DemoId;
  group: Group;
  cells: Record<Tier, boolean>;
  cloud?: boolean;
}

const ALL = { local: true, account: true, pro: true } as const;
const FROM_ACCOUNT = { local: false, account: true, pro: true } as const;

const ROWS: readonly Row[] = [
  { id: 'canvas', group: 'everyday', cells: ALL },
  { id: 'search', group: 'everyday', cells: ALL },
  { id: 'export', group: 'everyday', cells: ALL },
  { id: 'workspaces', group: 'everyday', cells: ALL },
  { id: 'templates', group: 'everyday', cells: ALL },
  { id: 'organizer', group: 'everyday', cells: ALL },
  { id: 'semantic', group: 'knowledge', cells: ALL },
  { id: 'privacy', group: 'safety', cells: ALL },
  { id: 'history', group: 'safety', cells: ALL },
  { id: 'sync', group: 'safety', cells: FROM_ACCOUNT, cloud: true },
  { id: 'backup', group: 'safety', cells: FROM_ACCOUNT, cloud: true },
  { id: 'exportPro', group: 'tools', cells: ALL },
  { id: 'miniapps', group: 'tools', cells: ALL },
];

const GROUPS: readonly Group[] = ['everyday', 'knowledge', 'safety', 'tools'];
const TIERS: readonly Tier[] = ['local', 'account', 'pro'];

export default function PlansDialog({ focus, intro }: { focus?: 'cloud'; intro?: 'welcome' }) {
  const t = useT();
  const services = useServices();
  const account = useAccountState();
  const tier = tierOf(account);
  const [demo, setDemo] = useState<DemoId>(focus === 'cloud' ? 'sync' : 'semantic');
  const [run, setRun] = useState(0);
  const [plans, setPlans] = useState<PlansResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const demoRef = useRef<HTMLElement>(null);
  const signedIn = account.phase === 'signed-in' || account.phase === 'offline';
  const close = () =>
    intro === 'welcome'
      ? useUi.getState().openDialog({ type: 'settings', tab: 'account' })
      : useUi.getState().closeDialog();

  useEffect(() => {
    if (!services.account.available) return;
    let alive = true;
    void services.account
      .plans()
      .then((value) => alive && setPlans(value))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [services]);

  const proPlan = useMemo(
    () => plans?.plans.find((p) => (p.tier ?? (p.id === 'free' ? 'account' : 'pro')) === 'pro'),
    [plans],
  );
  const subscribed =
    account.phase === 'signed-in' &&
    account.account.subscription !== null &&
    account.account.plan.id !== 'free';
  const value = (cell: boolean) =>
    cell ? (
      <Check size={15} className="plans-yes" aria-label={t('plans.included')} />
    ) : (
      <Minus size={15} className="plans-no" aria-label={t('plans.notIncluded')} />
    );

  const openAccount = () => {
    close();
    useUi.getState().openDialog({ type: 'settings', tab: 'account' });
  };

  const upgrade = async () => {
    if (!signedIn) return openAccount();
    if (!proPlan?.purchasable) return openAccount();
    setBusy(true);
    try {
      await services.account.checkout(proPlan.id);
    } catch {
      useUi.getState().toast({ message: t('plans.checkoutError'), tone: 'danger' });
      setBusy(false);
    }
  };

  const manage = async () => {
    setBusy(true);
    try {
      await services.account.portal();
    } catch {
      useUi.getState().toast({ message: t('plans.checkoutError'), tone: 'danger' });
      setBusy(false);
    }
  };

  const cta = (column: Tier) => {
    if (column === 'local')
      return tier === 'local' ? (
        <Button size="sm" disabled>
          {t('plans.cta.current')}
        </Button>
      ) : null;
    if (column === 'account') {
      if (!signedIn)
        return (
          <Button size="sm" variant="primary" icon={<UserRound size={13} />} onClick={openAccount}>
            {t('plans.cta.createAccount')}
          </Button>
        );
      return tier === 'account' ? (
        <Button size="sm" disabled>
          {t('plans.cta.current')}
        </Button>
      ) : null;
    }
    if (subscribed)
      return (
        <Button size="sm" disabled={busy} onClick={() => void manage()}>
          {t('plans.cta.manage')}
        </Button>
      );
    return (
      <Button
        size="sm"
        variant="primary"
        icon={<Crown size={13} />}
        disabled={busy}
        onClick={() => void upgrade()}
      >
        {t('plans.cta.upgrade')}
        {proPlan?.priceLabel ? ` · ${proPlan.priceLabel}` : ''}
      </Button>
    );
  };

  const cloudPlans: PublicPlan[] = plans?.enabled ? plans.plans : [];

  return (
    <Dialog
      open
      onClose={close}
      size="xl"
      className="plans-dialog"
      title={intro === 'welcome' ? t('plans.welcomeTitle') : t('plans.title')}
      description={intro === 'welcome' ? t('plans.welcomeSubtitle') : t('plans.subtitle')}
    >
      <div className="ui-dialog-body plans-body">
        <div className="plans-status">
          <span className="plans-current" data-tier={tier}>
            {t('plans.yourPlan')}: <strong>{t(`plans.tiers.${tier}.name`)}</strong>
          </span>
        </div>

        <div className="plans-tiers">
          {TIERS.map((column) => (
            <section
              key={column}
              className="plans-tier"
              data-tier={column}
              data-current={tier === column || undefined}
            >
              {column === 'pro' && <span className="plans-ribbon">{t('plans.recommended')}</span>}
              <span className="plans-tier-icon" aria-hidden="true">
                {column === 'local' ? (
                  <HardDrive size={18} />
                ) : column === 'account' ? (
                  <UserRound size={18} />
                ) : (
                  <Crown size={18} />
                )}
              </span>
              <h3>{t(`plans.tiers.${column}.name`)}</h3>
              <span className="plans-price">
                {column === 'pro' && proPlan?.priceLabel
                  ? proPlan.priceLabel
                  : t(`plans.tiers.${column}.price`)}
              </span>
              <p>{t(`plans.tiers.${column}.desc`)}</p>
              <div className="plans-cta">{cta(column)}</div>
            </section>
          ))}
        </div>

        <div className="plans-compare">
          <table className="plans-table">
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr-only">{t('plans.title')}</span>
                </th>
                {TIERS.map((column) => (
                  <th key={column} scope="col" data-current={tier === column || undefined}>
                    {t(`plans.tiers.${column}.short`)}
                  </th>
                ))}
              </tr>
            </thead>
            {GROUPS.map((group) => (
              <tbody key={group}>
                <tr className="plans-group">
                  <th scope="rowgroup" colSpan={4}>
                    {t(`plans.groups.${group}`)}
                  </th>
                </tr>
                {ROWS.filter((row) => row.group === group).map((row) => (
                  <tr key={row.id} data-active={demo === row.id || undefined}>
                    <th scope="row">
                      <button
                        type="button"
                        className="plans-row-btn"
                        aria-pressed={demo === row.id}
                        aria-label={t('plans.watch', { feature: t(`plans.rows.${row.id}.title`) })}
                        onClick={() => {
                          setDemo(row.id);
                          setRun((n) => n + 1);
                          requestAnimationFrame(() =>
                            demoRef.current?.scrollIntoView({
                              block: 'nearest',
                              behavior: 'smooth',
                            }),
                          );
                        }}
                      >
                        <Play size={11} aria-hidden="true" />
                        <span className="plans-row-text">
                          <span>{t(`plans.rows.${row.id}.title`)}</span>
                        </span>
                      </button>
                    </th>
                    {TIERS.map((column) => (
                      <td
                        key={column}
                        data-current={tier === column || undefined}
                        data-label={t(`plans.tiers.${column}.short`)}
                      >
                        {value(row.cells[column])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>

          <aside className="plans-demo" aria-live="polite" ref={demoRef}>
            <span className="plans-demo-eyebrow">{t('plans.demo.title')}</span>
            <FeatureDemo id={demo} run={run} />
            <div className="plans-demo-text">
              <h4>{t(`plans.rows.${demo}.title`)}</h4>
              <p>{t(`plans.rows.${demo}.desc`)}</p>
              <Button
                size="sm"
                variant="ghost"
                icon={<RotateCcw size={13} aria-hidden="true" />}
                onClick={() => setRun((n) => n + 1)}
              >
                {t('plans.demo.replay')}
              </Button>
            </div>
          </aside>
        </div>

        <section className="plans-cloud-section" aria-labelledby="plans-cloud-title">
          <div className="plans-cloud-head">
            <Cloud size={18} aria-hidden="true" />
            <div>
              <h3 id="plans-cloud-title">{t('plans.cloud.title')}</h3>
              <p>{t('plans.cloud.subtitle')}</p>
            </div>
          </div>
          {cloudPlans.length > 0 ? (
            <ul className="plans-cloud-list">
              {cloudPlans.map((plan) => (
                <li
                  key={plan.id}
                  data-current={
                    signedIn && account.phase === 'signed-in' && account.account.plan.id === plan.id
                      ? true
                      : undefined
                  }
                >
                  <strong>
                    {plan.name}
                    {plan.priceLabel && <span className="badge">{plan.priceLabel}</span>}
                  </strong>
                  <span>
                    {t('plans.cloud.storage', {
                      size: formatBytes(t.locale, plan.limits.storageBytes),
                    })}
                  </span>
                  <span>
                    {plan.limits.people === undefined
                      ? t('plans.cloud.devices', { count: plan.limits.devices })
                      : t('plans.cloud.people', { count: plan.limits.people })}
                  </span>
                  <span>
                    {t('plans.cloud.fileSize', {
                      size: formatBytes(t.locale, plan.limits.fileBytes),
                    })}
                  </span>
                  <span>{t('plans.cloud.retention', { count: plan.limits.retentionDays })}</span>
                  {plan.id === 'free' && <em>{t('plans.cloud.free')}</em>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">{t('plans.cloud.unavailable')}</p>
          )}
          <p className="plans-e2ee">
            <ShieldCheck size={13} aria-hidden="true" /> {t('plans.cloud.e2ee')}
          </p>
        </section>
      </div>
    </Dialog>
  );
}
