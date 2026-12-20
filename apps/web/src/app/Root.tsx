import { type Keyring } from '@omnory/crypto';
import { isDomainError, SCHEMA_VERSION } from '@omnory/domain';
import { createPlatform, type Platform } from '@omnory/platform';
import { MemoryVaultRepository, type PersistentVaultRepository } from '@omnory/storage';
import { Button, Callout } from '@omnory/ui';
import { AlertTriangle, DatabaseZap, Lock } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '../i18n';
import { LogoMark } from './Logo';
import { AppServices, ServicesContext } from './services';
import { keychainRemember, unlockVault, unlockWithKeychain } from './vault';
import { cameraStore } from '../state/camera';
import { useUi } from '../state/ui';
import { OcrService } from '../features/ocr/ocr';
import { SpaceManager } from './spaces';
import { SpaceNavigationContext } from './space-context';
import { WorkspaceSwitcher } from '../features/chrome/WorkspaceSwitcher';
import { LockScreen } from './LockScreen';

const SharedReadOnly = lazy(() => import('../features/sharing/SharedReadOnly'));
import { AccessGate } from '../features/sharing/AccessGate';
const Workspace = lazy(() => import('./Workspace'));

type Phase =
  | { name: 'booting' }
  | { name: 'storage-error' }
  | { name: 'future'; found: number }
  | {
      name: 'locked';
      repository: PersistentVaultRepository;
      keyring: Keyring;
      platform: Platform;
      reason?: 'idle';
    }
  | { name: 'ready'; services: AppServices };

export function Root() {
  const t = useT();
  const [phase, setPhase] = useState<Phase>({ name: 'booting' });
  const servicesRef = useRef<AppServices | null>(null);
  const managerRef = useRef<SpaceManager | null>(null);
  const bootTask = useRef<Promise<void> | null>(null);
  const busyRef = useRef(false);
  const lockRequested = useRef(false);
  const activeRef = useRef('default');
  const [activeId, setActiveId] = useState('default');
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    const platform =
      phase.name === 'ready'
        ? phase.services.platform
        : phase.name === 'locked'
          ? phase.platform
          : null;
    void platform?.setUiLocale?.(t.locale).catch(() => undefined);
  }, [phase, t.locale]);

  const start = useCallback(
    async (
      repository: PersistentVaultRepository | MemoryVaultRepository,
      platform: Platform,
      isProtected: boolean,
    ) => {
      const services = new AppServices(repository, platform, {
        workspaceId: activeRef.current,
        spaces: managerRef.current ?? undefined,
        temporary: repository instanceof MemoryVaultRepository,
        persistent: repository instanceof MemoryVaultRepository ? null : repository,
        protected: isProtected,
      });
      await services.open();
      if (services.settings.spaceName)
        await managerRef.current?.rename(activeRef.current, services.settings.spaceName);
      servicesRef.current = services;
      setPhase({ name: 'ready', services });
      if (platform.capabilities.kind === 'web') void platform.requestPersistence();
    },
    [],
  );

  const boot = useCallback(async () => {
    const platform = await createPlatform();
    let repository: PersistentVaultRepository;
    try {
      const manager = managerRef.current ?? (await SpaceManager.open(platform));
      managerRef.current = manager;
      activeRef.current = manager.getSnapshot().activeId;
      setActiveId(activeRef.current);
      repository = await manager.repository(activeRef.current);
    } catch (error) {
      if (isDomainError(error, 'storage.futureVersion')) {
        setPhase({ name: 'future', found: Number(error.details?.['found'] ?? SCHEMA_VERSION + 1) });
      } else setPhase({ name: 'storage-error' });
      return;
    }
    const system = await repository.system();
    if (
      system.keyring &&
      !repository.isSealed &&
      !(await unlockWithKeychain(platform, activeRef.current, repository))
    )
      setPhase({ name: 'locked', repository, keyring: system.keyring, platform });
    else await start(repository, platform, system.keyring !== null);
  }, [start]);

  useEffect(() => {
    if (!bootTask.current)
      bootTask.current = boot()
        .catch(() => setPhase({ name: 'storage-error' }))
        .finally(() => {
          bootTask.current = null;
        });
  }, [boot]);

  const lock = useCallback(async (reason?: 'idle') => {
    if (busyRef.current) {
      lockRequested.current = true;
      return;
    }
    const services = servicesRef.current;
    const repository = services?.mode.persistent;
    if (!services || !repository) return;
    await services.dispose();
    servicesRef.current = null;
    managerRef.current?.lockAll();
    repository.lock();
    const keyring = (await repository.system()).keyring;
    if (keyring)
      setPhase({ name: 'locked', repository, keyring, platform: services.platform, reason });
  }, []);

  const switchSpace = async (id: string) => {
    const manager = managerRef.current;
    if (!manager || busyRef.current || id === activeRef.current) return;
    busyRef.current = true;
    setSwitching(true);
    const previous = servicesRef.current;
    const previousId = activeRef.current;
    try {
      const next = await manager.repository(id);
      const system = await next.system();
      if (previous) {
        await previous.ocr?.destroy();
        previous.ocr = null;
        const ui = useUi.getState();
        if (ui.editingId)
          await previous.revisions.end(previous.store.getState().blocks.get(ui.editingId));
        ui.stopEditing();
        await previous.persistence.requireSaved();
        await previous.cloudReady;
        if (previous.sync.enabled && navigator.onLine !== false) {
          try {
            await previous.sync.syncNow();
          } catch {
            useUi.getState().toast({ message: t('spaces.cloudPending'), tone: 'warning' });
          }
        }
        await previous.sync.pause();
        await previous.persistence.requireSaved();
        const copyPhase = previous.localCopy.getStatus().phase;
        if (copyPhase === 'ready' || copyPhase === 'pending' || copyPhase === 'writing') {
          await previous.localCopy.update();
          if (previous.localCopy.getStatus().phase === 'error')
            useUi.getState().toast({ message: t('spaces.copyPending'), tone: 'warning' });
        }
        await previous.repository.setMeta('camera', cameraStore.camera);
        await previous.repository.setMeta('workspaceView', useUi.getState().view);
      }
      await manager.setActive(id);
      setPhase({ name: 'booting' });
      if (previous) {
        await previous.dispose();
        if (previous.mode.protected) previous.mode.persistent?.lock();
      }
      servicesRef.current = null;
      useUi.setState({
        selection: new Set(),
        editingId: null,
        editSelectionText: '',
        selectedConnector: null,
        dialog: null,
        contextMenu: null,
        revealReturn: null,
        listFilter: { kind: null, trash: false, collection: null },
        view: 'canvas',
        focusMode: false,
        guides: [],
        marquee: null,
        flashId: null,
      });
      activeRef.current = id;
      setActiveId(id);
      if (
        system.keyring &&
        !next.isSealed &&
        !(await unlockWithKeychain(manager.platform, id, next))
      )
        setPhase({
          name: 'locked',
          repository: next,
          keyring: system.keyring,
          platform: manager.platform,
        });
      else await start(next, manager.platform, system.keyring !== null);
    } catch (error) {
      if (previous && !previous.isClosed) {
        previous.ocr ??= new OcrService(previous);
        previous.sync.resume();
      } else {
        activeRef.current = previousId;
        setActiveId(previousId);
        await manager.setActive(previousId).catch(() => undefined);
        const repo = await manager.repository(previousId);
        const system = await repo.system();
        if (system.keyring && !repo.isSealed)
          setPhase({
            name: 'locked',
            repository: repo,
            keyring: system.keyring,
            platform: manager.platform,
          });
        else await start(repo, manager.platform, system.keyring !== null);
      }
      throw error;
    } finally {
      busyRef.current = false;
      setSwitching(false);
      if (lockRequested.current) {
        lockRequested.current = false;
        if (servicesRef.current?.mode.protected) await lock();
        else manager.lockAll();
      }
    }
  };
  const removeSpace = async (id: string) => {
    const manager = managerRef.current;
    const fallback = manager?.getSnapshot().spaces.find((s) => s.id !== id);
    if (!manager || !fallback) return;
    if (id === activeRef.current) await switchSpace(fallback.id);
    await manager.remove(id);
  };
  const createSpace = async (name: string) => {
    const manager = managerRef.current;
    if (!manager || busyRef.current) return;
    const entry = await manager.create(name);
    await switchSpace(entry.id);
  };

  useEffect(() => {
    if (phase.name !== 'ready') return;
    const match = /^\/share\/([a-f0-9-]{36})\/?$/.exec(location.pathname);
    if (match) {
      useUi.getState().openDialog({ type: 'acceptShare', id: match[1]! });
      history.replaceState(null, '', '/');
    }
  }, [phase]);

  const renderPhase = () => {
    if (phase.name === 'booting') {
      return (
        <div className="boot" aria-busy="true">
          <LogoMark size={28} />
        </div>
      );
    }

    if (phase.name === 'storage-error') {
      return (
        <main className="center-screen">
          <div className="center-card">
            <DatabaseZap size={22} aria-hidden="true" />
            <h1>{t('errors.storageTitle')}</h1>
            <p>{t('errors.storageBody')}</p>
            <Callout tone="warning">{t('errors.temporaryHint')}</Callout>
            <div className="center-actions">
              <Button onClick={() => void boot()}>{t('common.retry')}</Button>
              <Button
                variant="primary"
                onClick={async () => {
                  const platform = await createPlatform();
                  await start(new MemoryVaultRepository(), platform, false);
                }}
              >
                {t('errors.temporary')}
              </Button>
            </div>
          </div>
        </main>
      );
    }

    if (phase.name === 'future') {
      return (
        <main className="center-screen">
          <div className="center-card">
            <AlertTriangle size={22} aria-hidden="true" />
            <h1>{t('errors.futureTitle')}</h1>
            <p>{t('errors.futureBody')}</p>
            <p className="muted">
              {t('settings.schema')}: {phase.found} → {SCHEMA_VERSION}
            </p>
          </div>
        </main>
      );
    }

    if (phase.name === 'locked') {
      return (
        <>
          <div className="locked-space-switch">
            <WorkspaceSwitcher />
          </div>
          <LockScreen
            icon={<Lock size={18} aria-hidden="true" />}
            reason={phase.reason}
            hasRecovery={phase.keyring.recovery !== null}
            canRemember={Boolean(phase.platform.vaultKeys)}
            onKeychain={
              phase.platform.vaultKeys
                ? async () => {
                    const requestedId = activeRef.current;
                    const ok = await unlockWithKeychain(
                      phase.platform,
                      requestedId,
                      phase.repository,
                    );
                    if (ok && requestedId === activeRef.current && !busyRef.current)
                      await start(phase.repository, phase.platform, true);
                    return ok;
                  }
                : undefined
            }
            onUnlock={async (secret, via, remember) => {
              const requestedId = activeRef.current;
              const ok = await unlockVault(
                phase.repository,
                phase.keyring,
                secret,
                via,
                remember
                  ? keychainRemember(phase.platform, requestedId, phase.repository)
                  : undefined,
              );
              if (requestedId !== activeRef.current || busyRef.current) {
                phase.repository.lock();
                return false;
              }
              if (ok) await start(phase.repository, phase.platform, true);
              return ok;
            }}
          />
        </>
      );
    }

    return (
      <ServicesContext.Provider value={phase.services}>
        <Suspense
          fallback={
            <div className="boot" aria-busy="true">
              <LogoMark size={28} />
            </div>
          }
        >
          <AccessGate key={activeId}>
            {phase.services.accessRole === 'viewer' ? (
              <SharedReadOnly />
            ) : (
              <Workspace onLock={lock} />
            )}
          </AccessGate>
        </Suspense>
      </ServicesContext.Provider>
    );
  };
  const manager = managerRef.current;
  return (
    <SpaceNavigationContext.Provider
      value={
        manager && !(phase.name === 'ready' && phase.services.mode.temporary)
          ? { manager, currentId: activeId, busy: switching, switchSpace, createSpace, removeSpace }
          : null
      }
    >
      <div className="app-surface" inert={switching}>
        {renderPhase()}
      </div>
      {switching && (
        <div className="space-transition" role="status">
          {t('spaces.switching')}
        </div>
      )}
    </SpaceNavigationContext.Provider>
  );
}
