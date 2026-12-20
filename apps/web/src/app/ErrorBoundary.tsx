import { Component, type ReactNode } from 'react';
import { translate, useI18nStore } from '../i18n';

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    console.error('[omnory] ui error', error instanceof Error ? error.name : 'unknown');
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    const locale = useI18nStore.getState().locale;
    return (
      <main className="center-screen">
        <div className="center-card">
          <h1>{translate(locale, 'errors.crashTitle')}</h1>
          <p>{translate(locale, 'errors.crashBody')}</p>
          <button
            type="button"
            className="ui-btn"
            data-variant="primary"
            onClick={() => location.reload()}
          >
            {translate(locale, 'errors.reload')}
          </button>
        </div>
      </main>
    );
  }
}
