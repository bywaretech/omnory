import type { AccessSettings } from '@omnory/api-client';
import { Button, Callout } from '@omnory/ui';
import { useEffect, useState } from 'react';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';
import { accountError } from './AccountPanel';

function CountryRule({
  title,
  countries,
  value,
  onChange,
  disabled,
  onValid,
  defaultCountry,
}: {
  title: string;
  countries: { code: string; name: string }[];
  value: string[];
  onChange: (v: string[]) => void;
  disabled: boolean;
  defaultCountry: string | null;
  onValid: (v: boolean) => void;
}) {
  const t = useT();
  const [search, setSearch] = useState('');
  const [restricted, setRestricted] = useState(value.length > 0);
  useEffect(() => {
    onValid(!restricted || value.length > 0);
  }, [restricted, value.length, onValid]);
  return (
    <fieldset className="region-rule" disabled={disabled}>
      <legend className="ui-label">{title}</legend>
      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={restricted}
          onChange={(e) => {
            setRestricted(e.target.checked);
            onChange(e.target.checked ? [defaultCountry ?? 'BR'] : []);
          }}
        />
        {t('account.regions.restrict')}
      </label>
      {restricted ? (
        <>
          <label className="ui-field">
            <span className="ui-label">{t('account.regions.search')}</span>
            <input
              className="ui-input"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <span className="ui-hint" role="status">
            {t('account.regions.selected', { count: value.length })}
          </span>
          <div className="region-country-list">
            {countries
              .filter((c) =>
                (c.name + ' ' + c.code).toLocaleLowerCase().includes(search.toLocaleLowerCase()),
              )
              .map((c) => (
                <label className="checkbox-row" key={c.code}>
                  <input
                    type="checkbox"
                    checked={value.includes(c.code)}
                    onChange={(e) =>
                      onChange(
                        e.target.checked ? [...value, c.code] : value.filter((v) => v !== c.code),
                      )
                    }
                  />
                  {c.name} <span className="ui-hint">{c.code}</span>
                </label>
              ))}
          </div>
          {!value.length && <span className="ui-error">{t('account.regions.choose')}</span>}
        </>
      ) : (
        <span className="ui-hint">{t('account.regions.all')}</span>
      )}
    </fieldset>
  );
}

export function RegionSettings({ offline }: { offline: boolean }) {
  const t = useT();
  const { account } = useServices();
  const [settings, setSettings] = useState<AccessSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const [loginValid, setLoginValid] = useState(true);
  const [backupValid, setBackupValid] = useState(true);
  useEffect(() => {
    let live = true;
    void account.access().then(
      (s) => {
        if (live) {
          setSettings(s);
          setError(null);
        }
      },
      (e: unknown) => {
        if (live) setError(e);
      },
    );
    return () => {
      live = false;
    };
  }, [account]);
  const names = new Intl.DisplayNames([t.locale], { type: 'region' });
  const countries = (settings?.countries ?? [])
    .map((code) => ({ code, name: names.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name, t.locale));
  const change = (key: 'loginCountries' | 'backupCountries', value: string[]) => {
    setSaved(false);
    setError(null);
    setSettings((s) => (s ? { ...s, [key]: value } : s));
  };
  return (
    <form
      className="settings-block"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!settings || busy || offline || !loginValid || !backupValid) return;
        setBusy(true);
        setError(null);
        setSaved(false);
        try {
          setSettings(await account.updateAccess(settings));
          setSaved(true);
        } catch (e) {
          setError(e);
        } finally {
          setBusy(false);
        }
      }}
    >
      <span className="settings-label">{t('account.regions.title')}</span>
      <p className="ui-hint">{t('account.regions.hint')}</p>
      {settings ? (
        <>
          <Callout>
            {settings.currentCountry
              ? t('account.regions.current', {
                  country: names.of(settings.currentCountry) ?? settings.currentCountry,
                })
              : t('account.regions.unknown')}
          </Callout>
          {!settings.available && (
            <Callout tone="warning">{t('account.regions.unavailable')}</Callout>
          )}
          <CountryRule
            defaultCountry={settings.currentCountry}
            onValid={setLoginValid}
            title={t('account.regions.login')}
            countries={countries}
            value={settings.loginCountries}
            onChange={(v) => change('loginCountries', v)}
            disabled={busy || offline || !settings.available}
          />
          <CountryRule
            defaultCountry={settings.currentCountry}
            onValid={setBackupValid}
            title={t('account.regions.backup')}
            countries={countries}
            value={settings.backupCountries}
            onChange={(v) => change('backupCountries', v)}
            disabled={busy || offline || !settings.available}
          />
          <p className="ui-hint">{t('account.regions.localHint')}</p>
          <div className="settings-actions">
            <Button
              type="submit"
              disabled={busy || offline || !settings.available || !loginValid || !backupValid}
            >
              {t('account.regions.save')}
            </Button>
          </div>
        </>
      ) : (
        !error && <span role="status">{t('common.loading')}</span>
      )}
      {saved && (
        <span role="status" className="ui-hint">
          {t('account.regions.saved')}
        </span>
      )}
      {error != null && (
        <span role="alert" className="ui-error">
          {accountError(t, error)}
        </span>
      )}
    </form>
  );
}
