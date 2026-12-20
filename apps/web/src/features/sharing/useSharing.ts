import { SharingApi } from '@omnory/api-client';
import { apiBaseUrl } from '../account/api-base';
import { ApiError } from '@omnory/api-client';
import type { T } from '../../i18n';
export const sharingApi = new SharingApi(apiBaseUrl());
export function sharingError(t: T, error: unknown): string {
  const code = error instanceof ApiError ? error.code : (error as Error)?.message;
  if (code === 'not_owner') return t('sharing.notOwner');
  if (code === 'share_revoked') return t('sharing.unavailable');
  if (code === 'share_unavailable' || code === 'share_access_denied' || code === 'not_owner')
    return t('sharing.unavailable');
  if (code === 'share_own') return t('sharing.own');
  if (code === 'share_password') return t('sharing.wrongPassword');
  if (code === 'share_expiry') return t('sharing.invalidExpiry');
  if (code === 'device_limit') return t('sharing.deviceLimit');
  if (code === 'people_limit') return t('sharing.peopleLimit');
  if (code === 'rate_limited') return t('account.errors.rate_limited');
  if (code === 'backup_region_blocked' || code === 'login_region_blocked')
    return t(`account.errors.${code}`);
  return t('sharing.failed');
}
