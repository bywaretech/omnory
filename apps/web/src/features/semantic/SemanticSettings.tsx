import { Button } from '@omnory/ui';
import { Sparkles, Trash2 } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { SEMANTIC_VECTORS_KEY, useServices } from '../../app/services';
import { useT } from '../../i18n';
import { usePrefs } from '../../state/prefs';
import { useUi } from '../../state/ui';
import { removeSemanticCache } from './client';
import { SEMANTIC_MODEL, SEMANTIC_SIZE_MB } from './protocol';

export function useSemanticStatus() {
  const { semantic } = useServices();
  return useSyncExternalStore(semantic.subscribe, semantic.getStatus);
}

export function SemanticSettings() {
  const t = useT();
  const services = useServices();
  const enabled = usePrefs((s) => s.semantic);
  const status = useSemanticStatus();
  const percent = status.total > 0 ? `${Math.round((status.loaded / status.total) * 100)}%` : '';
  const line =
    status.phase === 'checking'
      ? t('semantic.checking')
      : status.phase === 'loading'
        ? t('semantic.loading', { progress: percent })
        : status.phase === 'missing'
          ? t('semantic.missing')
          : status.phase === 'failed'
            ? t('semantic.failed')
            : status.phase === 'ready'
              ? status.pending > 0
                ? t('semantic.indexing', { indexed: status.indexed, pending: status.pending })
                : t('semantic.ready', { count: status.indexed })
              : t('semantic.off');
  const remove = async () => {
    usePrefs.getState().set({ semantic: false });
    services.semantic.stop();
    await removeSemanticCache();
    await services.repository.setMeta(SEMANTIC_VECTORS_KEY, null).catch(() => undefined);
    useUi.getState().toast({ message: t('semantic.removed'), tone: 'success' });
  };
  return (
    <section className="settings-note semantic-settings" aria-labelledby="semantic-title">
      <span id="semantic-title" className="settings-label">
        {t('semantic.title')}
      </span>
      <p>{t('semantic.hint')}</p>
      <p className="muted small">
        {t('semantic.model', { model: SEMANTIC_MODEL.split('/')[1]!, size: SEMANTIC_SIZE_MB })}
      </p>
      <p role="status" className="semantic-status" data-phase={status.phase}>
        {line}
      </p>
      <div className="settings-actions">
        {enabled ? (
          <Button
            onClick={() => {
              usePrefs.getState().set({ semantic: false });
              services.semantic.stop();
            }}
          >
            {t('semantic.disable')}
          </Button>
        ) : (
          <Button
            variant="primary"
            icon={<Sparkles size={14} aria-hidden="true" />}
            onClick={() => {
              usePrefs.getState().set({ semantic: true });
              void services.semantic.start(services.store, services.semanticVectors);
            }}
          >
            {t('semantic.enable')}
          </Button>
        )}
        <Button
          variant="danger-ghost"
          icon={<Trash2 size={14} aria-hidden="true" />}
          onClick={() => void remove()}
        >
          {t('semantic.remove')}
        </Button>
      </div>
    </section>
  );
}
