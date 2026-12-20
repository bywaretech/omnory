import { Button } from '@omnory/ui';
import { ShieldOff, Trash2 } from 'lucide-react';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { Dialogs } from '../../app/Dialogs';
import { useServices } from '../../app/services';
import { useSpaceNavigation } from '../../app/space-context';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { WorkspaceSwitcher } from '../chrome/WorkspaceSwitcher';

const SHARE_LINK = /\/share\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;

export function shareIdFrom(text: string): string | null {
  const trimmed = text.trim();
  const direct = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)
    ? trimmed
    : null;
  if (direct) return direct.toLowerCase();
  try {
    return SHARE_LINK.exec(new URL(trimmed).pathname)?.[1]?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}

export function AccessGate({ children }: { children: ReactNode }) {
  const services = useServices();
  const revoked = useSyncExternalStore(services.subscribeAccess, services.getRevoked);
  return revoked ? <AccessRevoked role={revoked.role} /> : children;
}

function AccessRevoked({ role }: { role: 'viewer' | 'editor' }) {
  const t = useT();
  const nav = useSpaceNavigation();
  const [link, setLink] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [removing, setRemoving] = useState(false);
  const canRemove = nav !== null && nav.manager.getSnapshot().spaces.length > 1;
  return (
    <div className="shared-reader access-revoked">
      <header>
        <WorkspaceSwitcher />
        <span>{t(role === 'editor' ? 'sharing.editor' : 'sharing.viewer')}</span>
      </header>
      <main>
        <span className="access-revoked-icon" aria-hidden="true">
          <ShieldOff size={26} />
        </span>
        <h1>{t('sharing.revokedTitle')}</h1>
        <p>{t('sharing.revokedBody')}</p>
        <form
          className="access-revoked-form"
          onSubmit={(e) => {
            e.preventDefault();
            const id = shareIdFrom(link);
            setInvalid(!id);
            if (id) useUi.getState().openDialog({ type: 'acceptShare', id });
          }}
        >
          <label className="ui-field">
            <span className="ui-label">{t('sharing.revokedLink')}</span>
            <input
              className="ui-input"
              value={link}
              placeholder={t('sharing.revokedPlaceholder')}
              aria-invalid={invalid || undefined}
              onChange={(e) => {
                setLink(e.target.value);
                setInvalid(false);
              }}
            />
            <span className="ui-hint">{t('sharing.revokedLinkHint')}</span>
          </label>
          {invalid && (
            <span className="ui-error" role="alert">
              {t('sharing.revokedInvalid')}
            </span>
          )}
          <div className="access-revoked-actions">
            <Button type="submit" variant="primary" disabled={!link.trim()}>
              {t('sharing.revokedRequest')}
            </Button>
            {canRemove && (
              <Button
                variant="danger-ghost"
                icon={<Trash2 size={14} aria-hidden="true" />}
                disabled={removing}
                onClick={() => {
                  setRemoving(true);
                  void nav.removeSpace(nav.currentId).finally(() => setRemoving(false));
                }}
              >
                {t('sharing.revokedRemove')}
              </Button>
            )}
          </div>
        </form>
      </main>
      <Dialogs />
    </div>
  );
}
