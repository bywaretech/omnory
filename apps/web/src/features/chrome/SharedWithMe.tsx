import { SharingApi, type WorkspaceShare } from '@omnory/api-client';
import { Button } from '@omnory/ui';
import { Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { useSpaceNavigation } from '../../app/space-context';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { apiBaseUrl } from '../account/api-base';
import { type LocalShare, missingShares } from './shared-with-me';

type Navigation = NonNullable<ReturnType<typeof useSpaceNavigation>>;

async function load(nav: Navigation): Promise<WorkspaceShare[]> {
  const ids = nav.manager.getSnapshot().spaces.map((space) => space.id);
  const local: LocalShare[] = [];
  let token: string | undefined;
  for (const id of [nav.currentId, ...ids.filter((other) => other !== nav.currentId)]) {
    const meta = await nav.manager.peekMeta(id, ['sharedAccess', 'syncIdentity', 'accountSession']);
    token ??= (meta?.['accountSession'] as { token?: string } | null)?.token;
    const access = meta?.['sharedAccess'] as { shareId?: string; revokedAt?: number } | null;
    if (!access?.shareId || access.revokedAt !== undefined) continue;
    const identity = meta?.['syncIdentity'] as { vaultId?: string } | null;
    local.push({ shareId: access.shareId, vaultId: identity?.vaultId });
  }
  if (!token) return [];
  return missingShares((await new SharingApi(apiBaseUrl()).inbox(token)).shares, local);
}

export function SharedWithMe({ nav, onOpen }: { nav: Navigation; onOpen: () => void }) {
  const t = useT();
  const [shares, setShares] = useState<WorkspaceShare[]>([]);
  useEffect(() => {
    let live = true;
    void load(nav).then(
      (found) => {
        if (live) setShares(found);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [nav]);

  if (shares.length === 0) return null;
  return (
    <section className="space-shared" aria-labelledby="space-shared-title">
      <span className="ui-label" id="space-shared-title">
        {t('spaces.sharedWithYou')}
      </span>
      <ul>
        {shares.map((share) => {
          const owner = share.owner?.name || share.owner?.email || t('sharing.sharedWorkspace');
          return (
            <li key={share.id}>
              <Users size={14} aria-hidden="true" />
              <span className="space-option-name">{owner}</span>
              <span className="ui-hint">
                {t(share.role === 'viewer' ? 'spaces.sharedViewer' : 'spaces.sharedEditor')}
              </span>
              <Button
                size="sm"
                aria-label={t('spaces.openShared', { name: owner })}
                onClick={() => {
                  onOpen();
                  useUi.getState().openDialog({ type: 'acceptShare', id: share.id });
                }}
              >
                {t('spaces.open')}
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
