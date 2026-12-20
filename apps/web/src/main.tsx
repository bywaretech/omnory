import '@fontsource-variable/inter';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/600.css';
import '@omnory/ui/tokens.css';
import '@omnory/ui/components.css';
import '@omnory/editors/editors.css';
import './styles/app.css';
import './styles/miniapps.css';
import './styles/daily.css';
import './styles/onboarding.css';
import './styles/plans.css';
import './styles/miniapps-apps.css';
import './styles/presence.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Root } from './app/Root';
import { ErrorBoundary } from './app/ErrorBoundary';
import { installTrustedTypesPolicy } from './app/security';
import { registerServiceWorker } from './app/sw';
import { usePrefs } from './state/prefs';
import { loadLocale } from './i18n';

installTrustedTypesPolicy();
await loadLocale(usePrefs.getState().locale).catch(() => undefined);
registerServiceWorker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  </StrictMode>,
);
