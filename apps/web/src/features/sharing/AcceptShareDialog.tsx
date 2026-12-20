import { wipe } from '@omnory/crypto';
import { Button, Callout, Dialog } from '@omnory/ui';
import { useEffect, useState } from 'react';
import { useServices } from '../../app/services';
import { useSpaceNavigation } from '../../app/space-context';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { SignIn, useAccountState } from '../account/AccountPanel';
import { deviceLabel } from '../sync/controller';
import { apiBaseUrl } from '../account/api-base';
import type { ShareChallenge } from '@omnory/api-client';
import { emptySyncState } from '@omnory/sync';
import { localAccess } from './local-access';
import { sharingApi, sharingError } from './useSharing';
import { shareSecret, unlockShare } from './crypto';

export default function AcceptShareDialog({ id }: { id: string }) {
  const t = useT(),
    services = useServices(),
    nav = useSpaceNavigation(),
    account = useAccountState();
  const [challenge, setChallenge] = useState<ShareChallenge | null>(null);
  const [local, setLocal] = useState<string | null>();
  const [retype, setRetype] = useState(false);
  const [password, setPassword] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null);
  const signedIn = account.phase === 'signed-in';
  useEffect(() => {
    let live = true;
    void sharingApi.challenge(id, signedIn ? services.account.sessionToken() : undefined).then(
      (c) => {
        if (live) {
          setChallenge(c);
          setError(null);
        }
      },
      (e) => {
        if (live) setError(e);
      },
    );
    return () => {
      live = false;
    };
  }, [id, signedIn, services]);
  useEffect(() => {
    let live = true;
    setLocal(undefined);
    if (!challenge || !nav) return;
    void localAccess(nav.manager, id, challenge).then((found) => {
      if (live) setLocal(found);
    });
    return () => {
      live = false;
    };
  }, [challenge, id, nav]);
  const known = local && !retype && !challenge?.own ? local : null;
  return (
    <Dialog
      open
      title={t('sharing.acceptTitle')}
      onClose={() => !busy && useUi.getState().closeDialog()}
    >
      <div className="ui-dialog-body form-stack">
        <Callout>{t('sharing.privateHint')}</Callout>
        {(!challenge || challenge.requiresAccount) && !signedIn && (
          <>
            <p className="ui-hint">{t('sharing.loginHint')}</p>
            <SignIn />
          </>
        )}
        {challenge?.own && <Callout tone="warning">{t('sharing.own')}</Callout>}
        {known && (
          <>
            <Callout>
              <span role="status">{t('sharing.alreadyHere')}</span>
            </Callout>
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void nav!
                  .switchSpace(known)
                  .then(() => useUi.getState().closeDialog())
                  .catch(setError)
                  .finally(() => setBusy(false));
              }}
            >
              {t('sharing.accept')}
            </Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setRetype(true)}>
              {t('sharing.retype')}
            </Button>
          </>
        )}
        {challenge?.joinedVault && local === null && (
          <Callout>
            <span role="status">{t('sharing.alreadyAccount')}</span>
          </Callout>
        )}
        {challenge && !known && !challenge.own && (!challenge.requiresAccount || signedIn) && (
          <form
            className="form-stack"
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy || !nav) return;
              setBusy(true);
              setError(null);
              let key: Uint8Array | undefined;
              try {
                const secret = await shareSecret(password, challenge.salt);
                key = secret.key;
                let existingEntry: string | undefined;
                let resume: string | undefined;
                for (const candidate of nav.manager.getSnapshot().spaces) {
                  const repo = await nav.manager.repository(candidate.id);
                  const access = await repo
                    .getMeta<{ shareId?: string }>('sharedAccess')
                    .catch(() => null);
                  if (access?.shareId === id) {
                    const identity = await repo.getMeta<{ deviceId: string; token: string }>(
                      'syncIdentity',
                    );
                    if (identity) {
                      existingEntry = candidate.id;
                      resume = `${identity.deviceId}.${identity.token}`;
                      break;
                    }
                  }
                }
                const accepted = await sharingApi.accept(
                  id,
                  secret.proof,
                  deviceLabel(),
                  signedIn ? services.account.sessionToken() : undefined,
                  resume,
                );
                const syncKey = unlockShare(key, accepted.wrappedKey);
                if (existingEntry && resume === `${accepted.deviceId}.${accepted.token}`) {
                  await nav.switchSpace(existingEntry);
                  useUi.getState().closeDialog();
                  return;
                }
                const entry = await nav.manager.create(t('sharing.sharedWorkspace'), {
                  syncIdentity: {
                    serverUrl: apiBaseUrl(),
                    vaultId: accepted.vaultId,
                    deviceId: accepted.deviceId,
                    token: accepted.token,
                    syncKey,
                    shareId: id,
                    role: accepted.role,
                    guest: accepted.guest,
                  },
                  syncState: emptySyncState(),
                  syncEnabled: true,
                  sharedAccess: { shareId: id, role: accepted.role },
                  ...(signedIn
                    ? { accountSession: await services.repository.getMeta('accountSession') }
                    : {}),
                });
                await nav.switchSpace(entry.id);
                useUi.getState().closeDialog();
              } catch (e) {
                setError(e);
              } finally {
                wipe(key);
                setBusy(false);
              }
            }}
          >
            <p>{t(challenge.role === 'editor' ? 'sharing.editorHint' : 'sharing.viewerHint')}</p>
            {signedIn && (
              <span className="ui-hint">{t('account.signedInAs', { email: account.email })}</span>
            )}
            <label className="ui-field">
              <span className="ui-label">{t('sharing.password')}</span>
              <input
                autoFocus
                className="ui-input"
                type="password"
                autoComplete="off"
                minLength={12}
                maxLength={256}
                required
                disabled={busy}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <Button type="submit" variant="primary" disabled={busy || password.length < 12 || !nav}>
              {busy ? t('common.loading') : t('sharing.accept')}
            </Button>
          </form>
        )}
        {!challenge && !error && <span role="status">{t('common.loading')}</span>}
        {!nav && <Callout>{t('sharing.persistentRequired')}</Callout>}
        {error != null && (
          <span className="ui-error" role="alert">
            {sharingError(t, error)}
          </span>
        )}
      </div>
    </Dialog>
  );
}
