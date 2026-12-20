import { Button, Dialog } from '@omnory/ui';
import { Check, ChevronDown, Plus, TriangleAlert, Users } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useSpaceNavigation } from '../../app/space-context';
import { useT } from '../../i18n';
import { useSharedAccess } from './shared-access';
import { SharedWithMe } from './SharedWithMe';

export function WorkspaceSwitcher({
  currentName,
  onRename,
}: {
  currentName?: string;
  onRename?: (name: string) => Promise<void>;
}) {
  const nav = useSpaceNavigation();
  const t = useT();
  return nav ? (
    <WorkspaceSelector navigation={nav} currentName={currentName} onRename={onRename} />
  ) : (
    <span className="space-name">{currentName || t('topbar.defaultSpace')}</span>
  );
}
function WorkspaceSelector({
  navigation: nav,
  currentName,
  onRename,
}: {
  navigation: NonNullable<ReturnType<typeof useSpaceNavigation>>;
  currentName?: string;
  onRename?: (name: string) => Promise<void>;
}) {
  const t = useT();
  const catalog = useSyncExternalStore(nav.manager.subscribe, nav.manager.getSnapshot);
  const current = catalog.spaces.find((s) => s.id === nav.currentId);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [rename, setRename] = useState(currentName ?? current?.name ?? '');
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const shared = useSharedAccess(
    nav,
    catalog.spaces.map((s) => s.id),
    open,
  );
  const currentAccess = shared.get(nav.currentId);
  useEffect(() => {
    for (const [id, access] of shared)
      if (access.state === 'revoked' && id !== nav.currentId) void nav.manager.purgeRevoked(id);
  }, [shared, nav]);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(false);
    try {
      await action();
      setOpen(false);
      setName('');
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button
        type="button"
        className="space-name space-switch"
        aria-label={t('spaces.switch')}
        title={t('spaces.switch')}
        aria-haspopup="dialog"
        disabled={nav.busy}
        onClick={() => {
          setFilter('');
          setRename(currentName ?? current?.name ?? '');
          setOpen(true);
        }}
      >
        <span>{currentName || current?.name || t('topbar.defaultSpace')}</span>
        {currentAccess?.state === 'revoked' && (
          <span className="space-flag" data-tone="revoked" title={t('spaces.revokedHint')}>
            <TriangleAlert size={12} aria-hidden="true" />
            {t('spaces.revoked')}
          </span>
        )}
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      {open && (
        <Dialog
          open
          onClose={() => !busy && setOpen(false)}
          title={t('spaces.title')}
          description={t('spaces.hint')}
          size="md"
        >
          <div className="ui-dialog-body form-stack">
            <input
              className="ui-input"
              autoFocus
              value={filter}
              placeholder={t('spaces.filter')}
              aria-label={t('spaces.filter')}
              onChange={(e) => setFilter(e.target.value)}
            />
            <div className="space-options" role="group" aria-label={t('spaces.title')}>
              {catalog.spaces
                .filter((s) =>
                  (s.name || t('topbar.defaultSpace'))
                    .toLocaleLowerCase()
                    .includes(filter.toLocaleLowerCase()),
                )
                .sort(
                  (a, b) =>
                    Number(shared.get(a.id)?.state === 'revoked') -
                    Number(shared.get(b.id)?.state === 'revoked'),
                )
                .map((space) => {
                  const access = shared.get(space.id);
                  const revoked = access?.state === 'revoked';
                  return (
                    <Button
                      key={space.id}
                      disabled={busy}
                      data-revoked={revoked || undefined}
                      variant={space.id === nav.currentId ? 'primary' : 'ghost'}
                      aria-current={space.id === nav.currentId ? 'true' : undefined}
                      onClick={() => void run(() => nav.switchSpace(space.id))}
                      icon={
                        space.id === nav.currentId ? (
                          <Check size={14} aria-hidden="true" />
                        ) : undefined
                      }
                    >
                      <span className="space-option-name">
                        {space.name || t('topbar.defaultSpace')}
                      </span>
                      {access && (
                        <span className="space-option-flags">
                          <span className="space-flag" data-tone="shared">
                            <Users size={12} aria-hidden="true" />
                            {t(
                              access.role === 'viewer'
                                ? 'spaces.sharedViewer'
                                : 'spaces.sharedEditor',
                            )}
                          </span>
                          {revoked && (
                            <span className="space-flag" data-tone="revoked">
                              <TriangleAlert size={12} aria-hidden="true" />
                              {t('spaces.revoked')}
                            </span>
                          )}
                        </span>
                      )}
                    </Button>
                  );
                })}
            </div>
            <SharedWithMe nav={nav} onOpen={() => setOpen(false)} />
            {[...shared.values()].some((a) => a.state === 'revoked') && (
              <p className="ui-hint space-revoked-note">{t('spaces.revokedHint')}</p>
            )}
            {onRename && (
              <form
                className="space-rename"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (rename.trim()) void run(() => onRename(rename.trim()));
                }}
              >
                <label className="ui-field">
                  <span className="ui-label">{t('spaces.rename')}</span>
                  <input
                    className="ui-input"
                    value={rename}
                    maxLength={240}
                    onChange={(e) => setRename(e.target.value)}
                  />
                </label>
                <Button type="submit" size="sm" disabled={busy || !rename.trim()}>
                  {t('common.apply')}
                </Button>
              </form>
            )}
            <form
              className="form-stack"
              onSubmit={(e) => {
                e.preventDefault();
                if (!name.trim()) return;
                void run(() => nav.createSpace(name.trim()));
              }}
            >
              <label className="ui-field">
                <span className="ui-label">{t('spaces.newName')}</span>
                <input
                  className="ui-input"
                  value={name}
                  maxLength={240}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('spaces.example')}
                />
              </label>
              <Button
                type="submit"
                disabled={busy || !name.trim()}
                icon={<Plus size={14} aria-hidden="true" />}
              >
                {t('spaces.create')}
              </Button>
            </form>
            {busy && (
              <span role="status" className="ui-hint">
                {t('spaces.switching')}
              </span>
            )}
            {error && (
              <span className="ui-error" role="alert">
                {t('spaces.failed')}
              </span>
            )}
          </div>
        </Dialog>
      )}
    </>
  );
}
