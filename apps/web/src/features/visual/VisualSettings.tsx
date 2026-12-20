import { Button, Callout } from '@omnory/ui';
import { Images, Trash2 } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';
import { usePrefs } from '../../state/prefs';
import { useUi } from '../../state/ui';
import { removeVisualCache, weakDevice } from './client';
import { VISUAL_SIZE_MB, VISUAL_VECTORS_KEY } from './protocol';

export function useVisualStatus() {
  const { visual } = useServices();
  return useSyncExternalStore(visual.subscribe, visual.getStatus);
}

export function VisualSettings() {
  const t = useT();
  const services = useServices();
  const enabled = usePrefs((s) => s.visual);
  const status = useVisualStatus();
  const percent = status.total > 0 ? `${Math.round((status.loaded / status.total) * 100)}%` : '';
  const line =
    status.phase === 'checking'
      ? t('visual.checking')
      : status.phase === 'loading'
        ? t('visual.loading', { progress: percent })
        : status.phase === 'missing'
          ? t('visual.missing')
          : status.phase === 'failed'
            ? t('visual.failed')
            : status.phase === 'ready'
              ? status.pending > 0
                ? t('visual.indexing', { indexed: status.indexed, pending: status.pending })
                : t('visual.ready', { count: status.indexed })
              : t('visual.off');
  const remove = async () => {
    usePrefs.getState().set({ visual: false });
    services.visual.stop();
    await removeVisualCache();
    await services.repository.setMeta(VISUAL_VECTORS_KEY, null).catch(() => undefined);
    useUi.getState().toast({ message: t('visual.removed'), tone: 'success' });
  };
  return (
    <section className="settings-note visual-settings" aria-labelledby="visual-title">
      <span id="visual-title" className="settings-label">
        {t('visual.title')}
      </span>
      <p>{t('visual.hint')}</p>
      <p className="muted small">{t('visual.model', { size: VISUAL_SIZE_MB })}</p>
      {!enabled && weakDevice() && <Callout tone="warning">{t('visual.weak')}</Callout>}
      <p role="status" className="semantic-status" data-phase={status.phase}>
        {line}
      </p>
      <div className="settings-actions">
        {enabled ? (
          <Button
            onClick={() => {
              usePrefs.getState().set({ visual: false });
              services.visual.stop();
            }}
          >
            {t('visual.disable')}
          </Button>
        ) : (
          <Button
            variant="primary"
            icon={<Images size={14} aria-hidden="true" />}
            onClick={() => {
              usePrefs.getState().set({ visual: true });
              services.startVisual();
            }}
          >
            {t('visual.enable')}
          </Button>
        )}
        <Button
          variant="danger-ghost"
          icon={<Trash2 size={14} aria-hidden="true" />}
          onClick={() => void remove()}
        >
          {t('visual.remove')}
        </Button>
      </div>
    </section>
  );
}
