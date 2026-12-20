import { createElement, lazy, Suspense, useEffect } from 'react';
import { useUi } from '../../state/ui';
import { useOnboarding as useOnboardingStore } from './store';

const Layer = lazy(() => import('./OnboardingLayer'));

export function OnboardingHost() {
  const phase = useOnboardingStore((s) => s.phase);
  if (phase === 'off') return null;
  return createElement(Suspense, { fallback: null }, createElement(Layer));
}

function consumeLaunchParams(): boolean {
  const url = new URL(location.href);
  const params = url.searchParams;
  const shared = [params.get('share_title'), params.get('share_text'), params.get('share_url')]
    .map((v) => v?.trim() ?? '')
    .filter(Boolean);
  const capture = params.get('capture') === '1' || shared.length > 0;
  const view = params.get('view');
  if (!capture && !view) return false;
  for (const key of ['capture', 'share_title', 'share_text', 'share_url', 'view'])
    params.delete(key);
  history.replaceState(
    history.state,
    '',
    url.pathname + (params.size ? `?${params}` : '') + url.hash,
  );
  if (view === 'timeline' || view === 'graph' || view === 'list' || view === 'gallery')
    useUi.getState().setView(view);
  if (capture)
    useUi.getState().openDialog({
      type: 'capture',
      text: [...new Set(shared)].join('\n').slice(0, 100_000),
    });
  return true;
}

export function useOnboarding() {
  useEffect(() => {
    const store = useOnboardingStore.getState();
    const offUi = useUi.subscribe((state, previous) => {
      const record = useOnboardingStore.getState().record;
      if (state.dialog !== previous.dialog && state.dialog) {
        if (state.dialog.type === 'search') record('search');
        else if (state.dialog.type === 'capture') record('capture');
        else if (state.dialog.type === 'organizer') record('organize');
      }
      if (state.view !== previous.view && (state.view === 'graph' || state.view === 'timeline'))
        record('views');
    });
    if (consumeLaunchParams() || store.seen || navigator.webdriver) return offUi;
    const timer = setTimeout(() => {
      if (useUi.getState().dialog === null) useOnboardingStore.getState().start();
    }, 500);
    return () => {
      clearTimeout(timer);
      offUi();
    };
  }, []);
}
