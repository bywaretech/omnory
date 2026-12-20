import { preloadEditors } from '@omnory/editors';
import { lazy, Suspense, useCallback, useEffect } from 'react';
import { CanvasView } from '../features/canvas/CanvasView';
import { ContextMenu } from '../features/chrome/ContextMenu';
import { Dock } from '../features/chrome/Dock';
import { Pills } from '../features/chrome/Pills';
import { SideRail } from '../features/chrome/SideRail';
import { Announcer, Toasts } from '../features/chrome/Toasts';
import { TopBar } from '../features/chrome/TopBar';
import { ZoomControls } from '../features/chrome/ZoomControls';
import { Inspector } from '../features/inspector/Inspector';
import { useT } from '../i18n';
import { usePrefs } from '../state/prefs';
import { useUi } from '../state/ui';
import { ActionsProvider, useActions } from './ActionsContext';
import { useServices } from './services';
import { tr } from './tr';
import { useAutoLock, useGlobalKeys } from './useGlobalKeys';
import { Dialogs, preloadDialogs } from './Dialogs';
import { appControls } from './controls';
import { useBillingReturn } from '../features/account/useBillingReturn';
import { useReminders } from '../features/agenda/reminders';
import { useDesktopLinks } from './useDesktopLinks';
import { OnboardingHost, useOnboarding } from '../features/onboarding/useOnboarding';
import { CanvasFacets } from '../features/tags/FacetBar';
import { VoiceRecorder } from '../features/recorder/VoiceRecorder';
import { usePresenceFeed } from '../features/presence/usePresenceFeed';
import { ViewPresence } from '../features/presence/ViewPresence';

const ListView = lazy(() => import('../features/views/ListView'));
const GalleryView = lazy(() => import('../features/views/GalleryView'));
const TimelineView = lazy(() => import('../features/views/TimelineView'));
const GraphView = lazy(() => import('../features/graph/GraphView'));

function WorkspaceInner({ onLock }: { onLock: (reason?: 'idle') => void }) {
  const services = useServices();
  const actions = useActions();
  const t = useT();
  const view = useUi((s) => s.view);
  const focusMode = useUi((s) => s.focusMode);
  const inspectorOpen = useUi((s) => s.inspectorOpen);
  const lockManually = useCallback(() => onLock(), [onLock]);
  useEffect(() => {
    appControls.lock = lockManually;
  }, [lockManually]);
  useGlobalKeys(services, actions, lockManually);
  useBillingReturn();
  useAutoLock(services, onLock);
  useReminders(services, actions);
  useDesktopLinks(services);
  useOnboarding();
  usePresenceFeed();

  useEffect(() => {
    void preloadEditors().catch(() => undefined);
    const idle = globalThis.requestIdleCallback ?? ((fn: () => void) => setTimeout(fn, 300));
    idle(() => void preloadDialogs().catch(() => undefined));
  }, []);

  useEffect(() => {
    const accelerator = usePrefs.getState().captureShortcut;
    if (accelerator && services.platform.capabilities.globalShortcut)
      void services.platform.setCaptureShortcut(accelerator);
    const onCapture = () => useUi.getState().openDialog({ type: 'capture' });
    window.addEventListener('omnory:quick-capture', onCapture);
    return () => window.removeEventListener('omnory:quick-capture', onCapture);
  }, [services, actions]);

  useEffect(() => {
    if (services.quarantined > 0) {
      useUi.getState().toast({
        message: tr('errors.quarantined', { count: services.quarantined }),
        tone: 'warning',
        duration: 10_000,
      });
    }
  }, [services]);

  return (
    <div
      className="workspace"
      data-storage={services.mode.persistent?.kind ?? 'memory'}
      data-focus-mode={focusMode || undefined}
      data-inspector={inspectorOpen || undefined}
    >
      <a className="skip-link" href="#main-view" onClick={() => useUi.getState().setView('list')}>
        {t('a11y.skip')}
      </a>
      {!focusMode && <TopBar onLock={lockManually} />}
      <div className="workspace-body">
        {!focusMode && <SideRail />}
        <main id="main-view" className="workspace-main">
          {view === 'canvas' ? (
            <>
              <CanvasView />
              {!focusMode && (
                <>
                  <Dock />
                  <ZoomControls />
                </>
              )}
              <Pills />
              {!focusMode && <CanvasFacets />}
            </>
          ) : (
            <Suspense fallback={null}>
              {view === 'list' ? (
                <ListView />
              ) : view === 'gallery' ? (
                <GalleryView />
              ) : view === 'graph' ? (
                <GraphView />
              ) : (
                <TimelineView />
              )}
              {view !== 'graph' && <ViewPresence view={view} />}
            </Suspense>
          )}
        </main>
        {inspectorOpen && !focusMode && <Inspector />}
      </div>
      <ContextMenu />
      <VoiceRecorder />
      {!focusMode && <OnboardingHost />}
      <Toasts />
      <Announcer />
      <Dialogs />
    </div>
  );
}

export default function Workspace({ onLock }: { onLock: (reason?: 'idle') => void }) {
  return (
    <ActionsProvider>
      <WorkspaceInner onLock={onLock} />
    </ActionsProvider>
  );
}
