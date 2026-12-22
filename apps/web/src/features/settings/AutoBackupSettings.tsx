import { Button, Callout, Switch } from '@omnory/ui';
import { X } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { useServices } from '../../app/services';
import { formatDateTime, useT } from '../../i18n';
import { KEEP_OPTIONS, MAX_TIMES, nextSlot, normalizeTimes } from './auto-backup-schedule';

const PRESETS = ['07:00', '08:00', '09:00', '12:00', '18:00', '22:00'];

export function AutoBackupSettings() {
  const t = useT();
  const { autoBackup } = useServices();
  const config = useSyncExternalStore(autoBackup.subscribe, autoBackup.getConfig);
  const status = useSyncExternalStore(autoBackup.subscribe, autoBackup.getStatus);
  const [custom, setCustom] = useState('');
  const [error, setError] = useState(false);
  if (!autoBackup.supported) return null;

  const guard = async (action: () => Promise<void>) => {
    setError(false);
    try {
      await action();
    } catch (e) {
      if ((e as DOMException).name !== 'AbortError') setError(true);
    }
  };
  const toggleTime = (time: string) =>
    autoBackup.setTimes(
      normalizeTimes(
        config.times.includes(time)
          ? config.times.filter((x) => x !== time)
          : [...config.times, time],
      ),
    );
  const next = config.enabled ? nextSlot(config.times, new Date()) : null;
  const addCustom = () => {
    if (!custom || config.times.length >= MAX_TIMES) return;
    autoBackup.setTimes(normalizeTimes([...config.times, custom]));
    setCustom('');
  };
  const times = [...new Set([...PRESETS, ...config.times])].sort();

  return (
    <div className="settings-block" data-testid="auto-backup">
      <span className="settings-label">{t('autoBackup.title')}</span>
      <p className="ui-hint">{t('autoBackup.body')}</p>

      <div className="settings-actions">
        <Button size="sm" onClick={() => void guard(() => autoBackup.chooseFolder())}>
          {status.folder ? t('autoBackup.changeFolder') : t('autoBackup.chooseFolder')}
        </Button>
        {status.folder && (
          <Button size="sm" onClick={() => void guard(() => autoBackup.clearFolder())}>
            {t('autoBackup.removeFolder')}
          </Button>
        )}
      </div>
      <p className="ui-hint" data-testid="auto-backup-folder">
        {status.folder
          ? t('autoBackup.folder', { folder: status.folder })
          : t('autoBackup.noFolder')}
      </p>

      <label className="checkbox-row">
        <Switch
          label={t('autoBackup.enable')}
          checked={config.enabled}
          onChange={(enabled) => autoBackup.setEnabled(enabled)}
        />
        {t('autoBackup.enable')}
      </label>

      {config.enabled && (
        <>
          <span className="settings-label">{t('autoBackup.times')}</span>
          <div className="settings-actions" role="group" aria-label={t('autoBackup.times')}>
            {times.map((time) => {
              const on = config.times.includes(time);
              return (
                <Button
                  key={time}
                  size="sm"
                  variant={on ? 'primary' : undefined}
                  aria-pressed={on}
                  onClick={() => toggleTime(time)}
                  icon={
                    on && !PRESETS.includes(time) ? <X size={12} aria-hidden="true" /> : undefined
                  }
                >
                  {time}
                </Button>
              );
            })}
          </div>
          <div className="settings-actions">
            <input
              className="ui-input"
              type="time"
              aria-label={t('autoBackup.customTime')}
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
            />
            <Button size="sm" disabled={!custom} onClick={addCustom}>
              {t('autoBackup.addTime')}
            </Button>
          </div>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={config.onStart}
              onChange={(e) => autoBackup.setOnStart(e.target.checked)}
            />
            {t('autoBackup.onStart')}
          </label>
          <label className="ui-field">
            <span className="ui-label">{t('autoBackup.keep')}</span>
            <select
              className="ui-select"
              value={config.keep}
              onChange={(e) => autoBackup.setKeep(Number(e.target.value))}
            >
              {[...new Set([...KEEP_OPTIONS, config.keep])]
                .sort((a, b) => a - b)
                .map((n) => (
                  <option key={n} value={n}>
                    {t('autoBackup.keepCount', { count: n })}
                  </option>
                ))}
            </select>
          </label>
          <p className="ui-hint">{t('autoBackup.retention')}</p>
          <div role="status" aria-live="polite" data-testid="auto-backup-status">
            {t(`autoBackup.${status.phase}`)}
            {status.at && (
              <span className="ui-hint">
                {' · '}
                {t('autoBackup.last', { when: formatDateTime(t.locale, status.at) })}
              </span>
            )}
            {next && (
              <span className="ui-hint">
                {' · '}
                {t('autoBackup.next', { when: formatDateTime(t.locale, next) })}
              </span>
            )}
          </div>
          <div className="settings-actions">
            <Button
              size="sm"
              disabled={!status.folder || status.phase === 'writing'}
              onClick={() => void guard(() => autoBackup.runNow())}
            >
              {t('autoBackup.now')}
            </Button>
            {status.phase === 'permission' && (
              <Button size="sm" onClick={() => void guard(() => autoBackup.authorize())}>
                {t('autoBackup.authorize')}
              </Button>
            )}
          </div>
          {config.enabled && !status.encrypted && status.at && (
            <Callout tone="warning">{t('autoBackup.plainWarning')}</Callout>
          )}
          {status.partial && <Callout tone="warning">{t('autoBackup.partial')}</Callout>}
        </>
      )}
      {(error || status.phase === 'error') && (
        <Callout tone="warning">{t('autoBackup.failed')}</Callout>
      )}
    </div>
  );
}
