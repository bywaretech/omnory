import { trashedBlocks } from '@omnory/application';
import { SCHEMA_VERSION } from '@omnory/domain';
import type { StorageInfo } from '@omnory/platform';
import { Button, Callout, Dialog, Segmented, Switch } from '@omnory/ui';
import {
  Archive,
  HardDrive,
  Keyboard,
  KeyRound,
  Lock,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { forgetKeychain } from '../../app/vault';
import { appControls } from '../../app/controls';
import { VisualSettings } from '../visual/VisualSettings';
import { IntegritySettings } from './IntegritySettings';
import { AutoBackupSettings } from './AutoBackupSettings';
import { LocalCopySettings } from './LocalCopySettings';
import { SyncPanel } from '../sync/SyncPanel';
import { useDoc, useServices, useVaultSettings } from '../../app/services';
import { formatBytes, LOCALES, type Locale, useT } from '../../i18n';
import { type MotionPref, type ThemePref, usePrefs } from '../../state/prefs';
import { type SettingsTab, useUi } from '../../state/ui';
import { SemanticSettings } from '../semantic/SemanticSettings';
import { ThirdPartyLicenses } from './ThirdPartyLicenses';
import { AccountPanel, LegalLinks } from '../account/AccountPanel';

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="settings-row">
      <div>
        <span className="settings-label">{label}</span>
        {hint && <span className="ui-hint">{hint}</span>}
      </div>
      <div className="settings-control">{children}</div>
    </div>
  );
}

function General() {
  const t = useT();
  const prefs = usePrefs();
  const services = useServices();
  const [shortcutDraft, setShortcutDraft] = useState(
    prefs.captureShortcut ?? 'CommandOrControl+Shift+Space',
  );
  return (
    <>
      <Row label={t('settings.language')}>
        <select
          className="ui-select"
          value={prefs.locale}
          onChange={(e) => prefs.set({ locale: e.target.value as Locale })}
        >
          {LOCALES.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
      </Row>
      <Row label={t('settings.theme')}>
        <select
          className="ui-select"
          value={prefs.theme}
          onChange={(e) => prefs.set({ theme: e.target.value as ThemePref })}
        >
          {(['system', 'light', 'dark', 'hc-light', 'hc-dark'] as const).map((theme) => (
            <option key={theme} value={theme}>
              {t(`settings.themes.${theme}`)}
            </option>
          ))}
        </select>
      </Row>
      <Row label={t('settings.motion')}>
        <Segmented<MotionPref>
          label={t('settings.motion')}
          value={prefs.motion}
          onChange={(motion) => prefs.set({ motion })}
          options={(['system', 'reduce', 'full'] as const).map((m) => ({
            value: m,
            label: t(`settings.motions.${m}`),
          }))}
        />
      </Row>
      <Row label={t('settings.grid')}>
        <Switch
          label={t('settings.grid')}
          checked={prefs.grid}
          onChange={(grid) => prefs.set({ grid })}
        />
      </Row>
      <Row label={t('settings.snap')}>
        <Switch
          label={t('settings.snap')}
          checked={prefs.snap}
          onChange={(snap) => prefs.set({ snap })}
        />
      </Row>
      <Row label={t('settings.minimap')}>
        <Switch
          label={t('settings.minimap')}
          checked={prefs.minimap}
          onChange={(minimap) => prefs.set({ minimap })}
        />
      </Row>
      {services.platform.capabilities.globalShortcut && (
        <Row label={t('capture.title')} hint={t('capture.hint')}>
          <div className="capture-control">
            <input
              className="ui-input"
              value={shortcutDraft}
              aria-label={t('capture.title')}
              onChange={(e) => setShortcutDraft(e.target.value)}
            />
            <Switch
              label={t('capture.title')}
              checked={prefs.captureShortcut !== null}
              onChange={async (on) => {
                const accelerator = on ? shortcutDraft.trim() : null;
                const result = await services.platform.setCaptureShortcut(accelerator);
                if (result.ok) {
                  prefs.set({ captureShortcut: accelerator });
                  if (accelerator)
                    useUi.getState().toast({
                      message: t('capture.enabled', { shortcut: accelerator }),
                      tone: 'success',
                    });
                } else {
                  useUi.getState().toast({
                    message: t('capture.failed', { reason: result.reason }),
                    tone: 'danger',
                  });
                }
              }}
            />
          </div>
        </Row>
      )}
      <Row label={t('topbar.shortcuts')}>
        <Button
          size="sm"
          icon={<Keyboard size={14} aria-hidden="true" />}
          onClick={() => useUi.getState().openDialog({ type: 'shortcuts' })}
        >
          {t('settings.shortcutsButton')}
        </Button>
      </Row>
    </>
  );
}

function KeychainRow() {
  const t = useT();
  const services = useServices();
  const [remembered, setRemembered] = useState(false);
  useEffect(() => {
    if (!services.platform.vaultKeys) return;
    let alive = true;
    void services.repository
      .getMeta('vaultKeyCheck')
      .then((value) => alive && setRemembered(typeof value === 'string'))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [services]);
  if (!remembered) return null;
  return (
    <Row label={t('vault.keychainRemembered')}>
      <Button
        size="sm"
        icon={<KeyRound size={14} aria-hidden="true" />}
        onClick={() =>
          void forgetKeychain(services).then(() => {
            setRemembered(false);
            useUi.getState().toast({ message: t('vault.keychainForgotten'), tone: 'success' });
          })
        }
      >
        {t('vault.keychainForget')}
      </Button>
    </Row>
  );
}

function Privacy() {
  const t = useT();
  const services = useServices();
  const settings = useVaultSettings();
  const isProtected = services.mode.protected;
  return (
    <>
      <Callout
        tone={isProtected ? 'success' : 'info'}
        icon={isProtected ? <ShieldCheck size={16} /> : <ShieldOff size={16} />}
      >
        <strong>
          {t('settings.protection')}: {isProtected ? t('common.on') : t('common.off')}
        </strong>
        <br />
        {isProtected ? t('settings.protectionOn') : t('settings.protectionOff')}
      </Callout>
      {services.mode.temporary ? null : isProtected ? (
        <>
          <Row label={t('settings.autoLock')}>
            <select
              className="ui-select"
              value={settings.autoLockMinutes}
              onChange={(e) =>
                void services.updateSettings({ autoLockMinutes: Number(e.target.value) })
              }
            >
              {([0, 5, 15, 60] as const).map((m) => (
                <option key={m} value={m}>
                  {t(`settings.autoLocks.${m}`)}
                </option>
              ))}
            </select>
          </Row>
          <div className="settings-actions">
            <Button icon={<Lock size={14} aria-hidden="true" />} onClick={() => appControls.lock()}>
              {t('settings.lockNow')}
            </Button>
            <Button
              onClick={() => useUi.getState().openDialog({ type: 'protect', mode: 'change' })}
            >
              {t('settings.changePassword')}
            </Button>
            <Button
              variant="danger-ghost"
              onClick={() => useUi.getState().openDialog({ type: 'protect', mode: 'disable' })}
            >
              {t('settings.disable')}
            </Button>
          </div>
          <KeychainRow />
        </>
      ) : (
        <div className="settings-actions">
          <Button
            variant="primary"
            icon={<Lock size={14} aria-hidden="true" />}
            onClick={() => useUi.getState().openDialog({ type: 'protect', mode: 'enable' })}
          >
            {t('settings.enable')}
          </Button>
        </div>
      )}
      <SemanticSettings />
      <VisualSettings />
      <div className="settings-note">
        <span className="settings-label">{t('settings.network')}</span>
        <p>{t('settings.networkNone')}</p>
      </div>
      <div className="settings-note">
        <span className="settings-label">{t('settings.legal')}</span>
        <LegalLinks />
      </div>
    </>
  );
}

function Data() {
  const t = useT();
  const services = useServices();
  const settings = useVaultSettings();
  const trashCount = useDoc((s) => trashedBlocks(s).length);
  const [info, setInfo] = useState<StorageInfo | null>(null);
  useEffect(() => {
    void services.platform.storageInfo().then(setInfo);
  }, [services]);
  return (
    <>
      <Row
        label={t('settings.storage')}
        hint={
          services.platform.capabilities.kind === 'desktop'
            ? t('settings.desktop')
            : info?.persisted
              ? t('settings.persisted')
              : t('settings.notPersisted')
        }
      >
        <span className="settings-value">
          <HardDrive size={14} aria-hidden="true" />
          {info?.usage != null && info.quota != null
            ? t('settings.usage', {
                used: formatBytes(t.locale, info.usage),
                quota: formatBytes(t.locale, info.quota),
              })
            : t('settings.usageUnknown')}
        </span>
      </Row>
      {services.platform.capabilities.kind === 'web' && info?.persisted === false && (
        <div className="settings-actions">
          <Button
            size="sm"
            onClick={() =>
              void services.platform
                .requestPersistence()
                .then(() => services.platform.storageInfo().then(setInfo))
            }
          >
            {t('settings.requestPersist')}
          </Button>
        </div>
      )}
      <LocalCopySettings />
      <div className="settings-block">
        <span className="settings-label">{t('settings.backup')}</span>
        <p className="ui-hint">{t('settings.backupBody')}</p>
        <div className="settings-actions">
          <Button
            icon={<Archive size={14} aria-hidden="true" />}
            onClick={() => useUi.getState().openDialog({ type: 'backup' })}
          >
            {t('settings.createBackup')}
          </Button>
          <Button
            icon={<Upload size={14} aria-hidden="true" />}
            onClick={() => useUi.getState().openDialog({ type: 'restore' })}
          >
            {t('settings.restoreBackup')}
          </Button>
        </div>
      </div>
      <AutoBackupSettings />
      <IntegritySettings />
      <Row label={t('ocr.setting')} hint={t('ocr.settingHint')}>
        <Switch
          label={t('ocr.setting')}
          checked={settings.ocrEnabled}
          onChange={(ocrEnabled) => void services.updateSettings({ ocrEnabled })}
        />
      </Row>
      <Row label={t('settings.retention')}>
        <select
          className="ui-select"
          value={settings.trashRetentionDays}
          onChange={(e) =>
            void services.updateSettings({ trashRetentionDays: Number(e.target.value) })
          }
        >
          {([0, 7, 30, 90] as const).map((d) => (
            <option key={d} value={d}>
              {t(`settings.retentions.${d}`)}
            </option>
          ))}
        </select>
      </Row>
      <div className="settings-actions">
        <Button
          variant="danger-ghost"
          icon={<Trash2 size={14} aria-hidden="true" />}
          disabled={trashCount === 0}
          onClick={() => useUi.getState().openDialog({ type: 'confirmEmptyTrash' })}
        >
          {t('settings.emptyTrash')} ({trashCount})
        </Button>
      </div>
    </>
  );
}

function About() {
  const t = useT();
  return (
    <>
      <p className="settings-about">{t('settings.aboutBody')}</p>
      <dl className="inspector-list">
        <div className="inspector-row">
          <dt>{t('settings.version')}</dt>
          <dd>{__APP_VERSION__}</dd>
        </div>
        <div className="inspector-row">
          <dt>{t('settings.schema')}</dt>
          <dd>v{SCHEMA_VERSION}</dd>
        </div>
        <div className="inspector-row">
          <dt>{t('settings.network')}</dt>
          <dd>{t('settings.networkNone')}</dd>
        </div>
      </dl>
      <div className="settings-note">
        <span className="settings-label">{t('settings.legal')}</span>
        <LegalLinks />
      </div>
      <ThirdPartyLicenses />
    </>
  );
}

export default function SettingsDialog({ tab: initial }: { tab: SettingsTab }) {
  const t = useT();
  const [tab, setTab] = useState<SettingsTab>(initial);
  useEffect(() => setTab(initial), [initial]);
  return (
    <Dialog
      open
      onClose={() => useUi.getState().closeDialog()}
      title={t('settings.title')}
      size="lg"
    >
      <div className="settings-layout">
        <nav className="settings-tabs" role="tablist" aria-orientation="vertical">
          {(['general', 'privacy', 'data', 'account', 'sync', 'about'] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={tab === id}
              aria-controls={`panel-${id}`}
              onClick={() => setTab(id)}
            >
              {t(`settings.tabs.${id}`)}
            </button>
          ))}
        </nav>
        <section
          className="settings-panel"
          role="tabpanel"
          id={`panel-${tab}`}
          aria-labelledby={`tab-${tab}`}
        >
          {tab === 'general' && <General />}
          {tab === 'privacy' && <Privacy />}
          {tab === 'data' && <Data />}
          {tab === 'account' && <AccountPanel />}
          {tab === 'sync' && <SyncPanel />}
          {tab === 'about' && <About />}
        </section>
      </div>
    </Dialog>
  );
}
