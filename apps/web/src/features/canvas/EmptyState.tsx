import { Button, Kbd } from '@omnory/ui';
import { Compass, Keyboard, ShieldCheck, Sparkles } from 'lucide-react';
import { useActions } from '../../app/ActionsContext';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { createExample } from './example';
import { useOnboarding } from '../onboarding/store';

export function EmptyState() {
  const t = useT();
  const services = useServices();
  const actions = useActions();
  return (
    <div className="empty-state">
      <div className="empty-card">
        <h1>{t('canvas.emptyTitle')}</h1>
        <p>{t('canvas.emptyBody')}</p>
        <div className="empty-actions" data-stop-canvas>
          <Button
            icon={<Sparkles size={15} aria-hidden="true" />}
            onClick={() => createExample(services, actions)}
          >
            {t('canvas.example')}
          </Button>
          <Button
            variant="ghost"
            icon={<Compass size={15} aria-hidden="true" />}
            onClick={() => useOnboarding.getState().start()}
          >
            {t('daily.onboarding.welcome.tour')}
          </Button>
          <Button
            variant="ghost"
            icon={<Keyboard size={15} aria-hidden="true" />}
            onClick={() => useUi.getState().openDialog({ type: 'shortcuts' })}
          >
            {t('canvas.shortcuts')}
          </Button>
        </div>
        <div className="empty-hints" aria-hidden="true">
          <span>
            <Kbd shortcut="mod+k" /> {t('shortcuts.search')}
          </span>
          <span>
            <Kbd shortcut="mod+v" /> {t('menu.paste')}
          </span>
          <span>
            <Kbd shortcut="t" /> {t('shortcuts.newText')}
          </span>
        </div>
        <p className="empty-local">
          <ShieldCheck size={13} aria-hidden="true" />
          {services.mode.temporary ? t('status.temporary') : t('canvas.emptyLocal')}
        </p>
      </div>
    </div>
  );
}
