import { Button, Callout } from '@omnory/ui';
import { FileWarning, Locate, ShieldCheck, Trash2, Upload, Wrench } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useServices } from '../../app/services';
import { errorText } from '../../app/tr';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import {
  type IntegrityReport,
  repairAutomatically,
  replaceAsset,
  scanIntegrity,
} from './integrity';

const VISIBLE = 50;

export function IntegritySettings() {
  const t = useT();
  const services = useServices();
  const actions = useActions();
  const [report, setReport] = useState<IntegrityReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const replacing = useRef<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const run = async (task: () => Promise<string | null>) => {
    setBusy(true);
    try {
      setMessage(await task());
    } catch (error) {
      if ((error as DOMException).name !== 'AbortError') setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const scan = () =>
    run(async () => {
      controller.current?.abort();
      const abort = new AbortController();
      controller.current = abort;
      setReport(await scanIntegrity(services, abort.signal));
      return null;
    });

  const repairable =
    (report?.orphans.length ?? 0) + (report?.broken.filter((b) => b.previewOnly).length ?? 0);
  const lost = report?.broken.filter((b) => !b.previewOnly) ?? [];

  return (
    <div className="settings-block integrity">
      <span className="settings-label">{t('integrity.title')}</span>
      <p className="ui-hint">{t('integrity.body')}</p>
      <div className="settings-actions">
        <Button
          icon={<ShieldCheck size={14} aria-hidden="true" />}
          disabled={busy}
          onClick={() => void scan()}
        >
          {busy ? t('integrity.scanning') : t('integrity.scan')}
        </Button>
        {repairable > 0 && (
          <Button
            icon={<Wrench size={14} aria-hidden="true" />}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const fixed = await repairAutomatically(services, report!);
                setReport(await scanIntegrity(services));
                return t('integrity.repaired', { count: fixed });
              })
            }
          >
            {t('integrity.repair', { count: repairable })}
          </Button>
        )}
      </div>
      {message && (
        <p className="ui-hint" role="status">
          {message}
        </p>
      )}
      {report && (
        <div role="status">
          {repairable === 0 && lost.length === 0 ? (
            <Callout tone="success">{t('integrity.healthy', { count: report.assets })}</Callout>
          ) : (
            <>
              {report.orphans.length > 0 && (
                <p className="ui-hint">
                  {t('integrity.orphans', { count: report.orphans.length })}
                </p>
              )}
              {lost.length > 0 && (
                <Callout tone="warning">{t('integrity.lost', { count: lost.length })}</Callout>
              )}
            </>
          )}
        </div>
      )}
      {lost.length > 0 && (
        <ul className="integrity-list">
          {lost.slice(0, VISIBLE).map((item) => (
            <li key={item.id}>
              <FileWarning size={14} aria-hidden="true" />
              <span className="integrity-title">
                {item.title || t('common.untitled')}
                <small>{t(`kinds.${item.kind}`)}</small>
              </span>
              <Button
                size="sm"
                variant="ghost"
                icon={<Locate size={13} aria-hidden="true" />}
                onClick={() => {
                  useUi.getState().closeDialog();
                  actions.reveal(item.id);
                }}
              >
                {t('integrity.locate')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<Upload size={13} aria-hidden="true" />}
                disabled={busy}
                onClick={() => {
                  replacing.current = item.id;
                  picker.current?.click();
                }}
              >
                {t('integrity.replace')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<Trash2 size={13} aria-hidden="true" />}
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    services.commands.trash([item.id]);
                    setReport(await scanIntegrity(services));
                    return t('integrity.trashed');
                  })
                }
              >
                {t('integrity.trash')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={picker}
        type="file"
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          const id = replacing.current;
          event.target.value = '';
          if (!file || !id) return;
          void run(async () => {
            try {
              await replaceAsset(services, id as never, file);
            } catch (error) {
              if (error instanceof Error && error.message === 'kind')
                return t('integrity.wrongKind');
              throw error;
            }
            setReport(await scanIntegrity(services));
            return t('integrity.replaced');
          });
        }}
      />
    </div>
  );
}
