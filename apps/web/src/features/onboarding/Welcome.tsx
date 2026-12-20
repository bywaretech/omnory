import { Button } from '@omnory/ui';
import { ArrowRight, Compass, Search, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useActions } from '../../app/ActionsContext';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { createExample } from '../canvas/example';
import { useOnboarding } from './store';

export function Welcome() {
  const t = useT();
  const services = useServices();
  const actions = useActions();
  const primary = useRef<HTMLButtonElement>(null);
  const { beginTour, skip, endTour } = useOnboarding.getState();

  useEffect(() => {
    primary.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      skip();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [skip]);

  const startTour = () => {
    useUi.getState().closeDialog();
    useUi.getState().setView('canvas');
    beginTour();
  };

  const startExample = () => {
    useUi.getState().setView('canvas');
    if (services.store.getState().blocks.size === 0) createExample(services, actions);
    endTour();
  };

  const points = [
    { id: 'capture', icon: <Zap size={16} aria-hidden="true" /> },
    { id: 'find', icon: <Search size={16} aria-hidden="true" /> },
    { id: 'private', icon: <ShieldCheck size={16} aria-hidden="true" /> },
  ] as const;

  return (
    <div
      className="onb-welcome"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onb-welcome-title"
    >
      <div className="onb-welcome-card">
        <section className="onb-welcome-copy">
          <span className="onb-eyebrow">
            <Sparkles size={13} aria-hidden="true" /> {t('daily.onboarding.welcome.eyebrow')}
          </span>
          <h1 id="onb-welcome-title">{t('daily.onboarding.welcome.title')}</h1>
          <p className="onb-lede">{t('daily.onboarding.welcome.body')}</p>
          <div className="onb-actions">
            <Button
              ref={primary}
              variant="primary"
              icon={<Compass size={15} aria-hidden="true" />}
              onClick={startTour}
            >
              {t('daily.onboarding.welcome.tour')}
              <span className="onb-hint">· {t('daily.onboarding.welcome.tourHint')}</span>
            </Button>
            <Button icon={<ArrowRight size={15} aria-hidden="true" />} onClick={startExample}>
              {t('daily.onboarding.welcome.example')}
            </Button>
          </div>
          <button type="button" className="onb-skip" onClick={skip}>
            {t('daily.onboarding.welcome.skip')}
          </button>
          <ul className="onb-points">
            {points.map((point) => (
              <li key={point.id}>
                <span className="onb-point-icon" data-point={point.id}>
                  {point.icon}
                </span>
                <span>
                  <strong>{t(`daily.onboarding.welcome.${point.id}.title`)}</strong>
                  <span>{t(`daily.onboarding.welcome.${point.id}.body`)}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
        <div className="onb-art" aria-hidden="true">
          <div className="onb-board">
            <svg className="onb-links" viewBox="0 0 400 360" preserveAspectRatio="none">
              <path d="M120 96 C 190 96, 200 190, 262 196" />
              <path d="M140 250 C 190 250, 210 214, 262 210" />
            </svg>
            <div className="onb-card onb-card-note">
              <i className="onb-line w80" />
              <i className="onb-line w60" />
              <i className="onb-line w70" />
              <span className="onb-tag">#ideia</span>
            </div>
            <div className="onb-card onb-card-image">
              <span className="onb-sun" />
              <span className="onb-hill" />
            </div>
            <div className="onb-card onb-card-check">
              <span className="onb-check is-done" />
              <i className="onb-line w70" />
              <span className="onb-check is-done" />
              <i className="onb-line w50" />
              <span className="onb-check" />
              <i className="onb-line w60" />
            </div>
            <div className="onb-card onb-card-pdf">
              <span className="onb-pdf">PDF</span>
              <i className="onb-line w70" />
              <i className="onb-line w40" />
            </div>
            <div className="onb-cursor" />
          </div>
        </div>
      </div>
    </div>
  );
}
