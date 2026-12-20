import { utf8 } from '@omnory/crypto';
import { Button } from '@omnory/ui';
import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useServices } from '../../app/services';
import { formatDateTime, useT } from '../../i18n';
import { useUi } from '../../state/ui';

type Run = (fn: () => Promise<unknown>) => Promise<void>;

export function SyncCodes({ busy, run }: { busy: boolean; run: Run }) {
  const t = useT();
  const services = useServices();
  const { sync } = services;
  const [invite, setInvite] = useState<{ code: string; expiresAt: number } | null>(null);
  const [recovery, setRecovery] = useState<string | null>(null);
  const [copied, setCopied] = useState<'pairing' | 'recovery' | null>(null);
  const [now, setNow] = useState(Date.now);
  const [copyError, setCopyError] = useState(false);
  useEffect(() => {
    if (!invite) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [invite]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 2500);
    return () => clearTimeout(timer);
  }, [copied]);
  const expired = invite ? now >= invite.expiresAt : false;
  const copy = async (text: string, kind: 'pairing' | 'recovery') => {
    setCopyError(false);
    try {
      if (!navigator.clipboard) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(text);
      setCopied(kind);
    } catch {
      setCopyError(true);
    }
  };
  const copyButton = (text: string, kind: 'pairing' | 'recovery') => (
    <Button
      size="sm"
      disabled={busy || (kind === 'pairing' && expired)}
      icon={
        copied === kind ? (
          <Check size={13} aria-hidden="true" />
        ) : (
          <Copy size={13} aria-hidden="true" />
        )
      }
      onClick={() => void copy(text, kind)}
    >
      {copied === kind ? t('common.copied') : t('common.copy')}
    </Button>
  );
  return (
    <>
      <section className="settings-block sync-code-section" aria-labelledby="sync-recovery-title">
        <h3 className="settings-label" id="sync-recovery-title">
          {t('sync.recovery')}
        </h3>
        <p className="ui-hint">{t('sync.recoveryHint')}</p>
        {recovery ? (
          <>
            <div className="recovery-code">
              <code className="pairing-code" data-testid="sync-recovery-code">
                {recovery}
              </code>
            </div>
            <div className="settings-actions">
              {copyButton(recovery, 'recovery')}
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const result = await services.platform.saveFile({
                      suggestedName: 'Omnory-recovery.txt',
                      mime: 'text/plain',
                      data: utf8(recovery),
                    });
                    if (result === 'saved')
                      useUi.getState().toast({ message: t('sync.recoverySaved'), tone: 'success' });
                  })
                }
              >
                {t('sync.saveRecovery')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setRecovery(null);
                  setCopied(null);
                }}
              >
                {t('sync.hideCode')}
              </Button>
            </div>
          </>
        ) : (
          <div className="settings-actions">
            <Button size="sm" disabled={busy} onClick={() => setRecovery(sync.recoveryCode())}>
              {t('sync.showRecovery')}
            </Button>
          </div>
        )}
      </section>
      <section className="settings-block sync-code-section" aria-labelledby="sync-pairing-title">
        <h3 className="settings-label" id="sync-pairing-title">
          {t('sync.addDevice')}
        </h3>
        <p className="ui-hint">{t('sync.addDeviceHint')}</p>
        {invite && (
          <>
            <span className="ui-hint" role="status">
              {expired
                ? t('sync.codeExpired')
                : t('sync.codeExpires', { when: formatDateTime(t.locale, invite.expiresAt) })}
            </span>
            {!expired && (
              <div className="recovery-code">
                <code className="pairing-code" data-testid="pairing-code">
                  {invite.code}
                </code>
              </div>
            )}
          </>
        )}
        <div className="settings-actions">
          {invite && !expired && copyButton(invite.code, 'pairing')}
          <Button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                setInvite(await sync.invite());
                setCopied(null);
                setNow(Date.now());
              })
            }
          >
            {t(invite ? 'sync.regenerateCode' : 'sync.generateCode')}
          </Button>
          {invite && (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setInvite(null);
                setCopied(null);
              }}
            >
              {t('sync.hideCode')}
            </Button>
          )}
        </div>
      </section>
      {copyError && (
        <span className="ui-error" role="alert">
          {t('sync.copyFailed')}
        </span>
      )}
    </>
  );
}
