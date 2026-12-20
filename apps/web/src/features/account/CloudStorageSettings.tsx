import { Button, Callout } from '@omnory/ui';
import type { AccountSummary } from '@omnory/api-client';
import { useState, useSyncExternalStore } from 'react';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { accountError } from './AccountPanel';

export function CloudStorageSettings({
  account,
  offline,
}: {
  account: AccountSummary;
  offline: boolean;
}) {
  const t = useT();
  const services = useServices();
  const { sync } = services;
  useSyncExternalStore(sync.subscribe, () => `${sync.configured}:${sync.enabled}`);
  const [desired, setDesired] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const deliberateSpace =
    services.mode.spaces?.getSnapshot().spaces.find((s) => s.id === services.workspaceId)
      ?.createdLocally === true;
  const needsRecovery = !sync.configured && account.usage.vaults.length > 0 && !deliberateSpace;
  const showSync = () => useUi.getState().openDialog({ type: 'settings', tab: 'sync' });
  return (
    <section className="settings-block">
      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={desired ?? sync.enabled}
          disabled={busy || (offline && !sync.enabled) || !sync.available}
          onChange={async (e) => {
            const enabled = e.target.checked;
            if (enabled && needsRecovery) {
              showSync();
              return;
            }
            setDesired(enabled);
            setBusy(true);
            setError(null);
            try {
              await sync.setEnabled(enabled);
            } catch (error) {
              setError(accountError(t, error));
            } finally {
              setDesired(null);
              setBusy(false);
            }
          }}
        />
        {t('cloud.save')}
      </label>
      <p className="ui-hint">{t('cloud.hint')}</p>
      <p className="ui-hint" role="status">
        {busy
          ? t('cloud.working')
          : sync.enabled
            ? t('cloud.enabled')
            : sync.configured
              ? t('cloud.paused')
              : t('cloud.local')}
      </p>
      {needsRecovery && <Callout>{t('cloud.existing')}</Callout>}
      {deliberateSpace && !sync.configured && account.usage.vaults.length > 0 && (
        <Callout>{t('spaces.newCloud')}</Callout>
      )}
      <div className="settings-actions">
        <Button size="sm" onClick={showSync}>
          {t(needsRecovery ? 'cloud.recover' : 'cloud.manage')}
        </Button>
      </div>
      {sync.enabled && <p className="ui-hint">{t('cloud.recovery')}</p>}
      {error && (
        <span className="ui-error" role="alert">
          {error}
        </span>
      )}
    </section>
  );
}
