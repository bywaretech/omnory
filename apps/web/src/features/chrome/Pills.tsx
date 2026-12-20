import { Button } from '@omnory/ui';
import { CornerUpLeft, Sparkles, X } from 'lucide-react';
import { useActions } from '../../app/ActionsContext';
import { useDoc, useServices, useVaultSettings } from '../../app/services';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { removeExample } from '../canvas/example';

export function Pills() {
  const t = useT();
  const actions = useActions();
  const services = useServices();
  const revealReturn = useUi((s) => s.revealReturn);
  const settings = useVaultSettings();
  const exampleLive = useDoc((s) =>
    settings.exampleIds.some((id) => s.blocks.get(id)?.deletedAt === null),
  );
  if (!revealReturn && !exampleLive) return null;
  return (
    <div className="pills" data-stop-canvas>
      {revealReturn && (
        <div className="pill">
          <Button
            size="sm"
            variant="ghost"
            icon={<CornerUpLeft size={14} aria-hidden="true" />}
            onClick={() => actions.returnFromReveal()}
          >
            {t('canvas.backToPrevious')}
          </Button>
          <kbd className="pill-kbd">Esc</kbd>
          <button
            type="button"
            className="pill-close"
            aria-label={t('common.close')}
            onClick={() => useUi.getState().setRevealReturn(null)}
          >
            <X size={12} />
          </button>
        </div>
      )}
      {exampleLive && !revealReturn && (
        <div className="pill">
          <Sparkles size={14} aria-hidden="true" />
          <Button size="sm" variant="ghost" onClick={() => removeExample(services)}>
            {t('canvas.removeExample')}
          </Button>
        </div>
      )}
    </div>
  );
}
