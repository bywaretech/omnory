import type { AccountProfile, AccountSummary } from '@omnory/api-client';
import { Button } from '@omnory/ui';
import { useState } from 'react';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';
import { accountError } from './AccountPanel';
import { defaultAvatar, formatAvatar } from './avatar';
import { ProfileFields } from './ProfileFields';

export function ProfileSettings({
  account,
  offline,
}: {
  account: AccountSummary;
  offline: boolean;
}) {
  const t = useT();
  const services = useServices();
  const [profile, setProfile] = useState<AccountProfile>(() => ({
    name: account.profile?.name ?? '',
    avatar: account.profile?.avatar ?? formatAvatar(defaultAvatar(account.email)),
  }));
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  return (
    <form
      className="settings-block"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || photoBusy || offline) return;
        setBusy(true);
        setMessage('');
        setError('');
        try {
          await services.account.updateProfile(profile);
          setMessage(t('account.profile.saved'));
        } catch (e) {
          setError(accountError(t, e));
        } finally {
          setBusy(false);
        }
      }}
    >
      <span className="settings-label">{t('account.profile.title')}</span>
      <ProfileFields
        value={profile}
        fallbackKey={account.email}
        onChange={(p) => {
          setProfile(p);
          setMessage('');
        }}
        disabled={busy || offline}
        onBusy={setPhotoBusy}
      />
      <div className="settings-actions">
        <Button type="submit" disabled={busy || photoBusy || offline || !profile.name.trim()}>
          {t('account.profile.save')}
        </Button>
      </div>
      {message && (
        <span role="status" className="ui-hint">
          {message}
        </span>
      )}
      {error && (
        <span role="alert" className="ui-error">
          {error}
        </span>
      )}
    </form>
  );
}
