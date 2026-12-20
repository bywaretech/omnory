import { type DomainErrorCode, isDomainError } from '@omnory/domain';
import { type Locale, type MessageKey, type Params, translate, useI18nStore } from '../i18n';

export const tr = (key: MessageKey, params?: Params) =>
  translate(useI18nStore.getState().locale, key, params);

export const translator = (locale: Locale) => (key: MessageKey, params?: Params) =>
  translate(locale, key, params);

const DOMAIN_MESSAGES: Record<DomainErrorCode, MessageKey> = {
  'storage.unavailable': 'errors.storageTitle',
  'storage.quota': 'errors.quota',
  'storage.futureVersion': 'errors.futureTitle',
  'storage.corrupted': 'errors.corrupted',
  'vault.locked': 'errors.locked',
  'vault.wrongPassword': 'vault.wrong',
  'backup.invalid': 'errors.backupInvalid',
  'backup.checksum': 'errors.backupChecksum',
  'backup.futureVersion': 'errors.backupFuture',
  'backup.passwordRequired': 'backup.needsPassword',
  'file.tooLarge': 'errors.tooLarge',
  'file.unsupported': 'errors.unsupported',
  'export.cancelled': 'export.cancelled',
  'transform.invalidInput': 'errors.invalidInput',
};

export function errorText(error: unknown): string {
  if (isDomainError(error)) return tr(DOMAIN_MESSAGES[error.code], { path: '', ...error.details });
  const message = error instanceof Error ? error.message : String(error);
  return tr('errors.generic', { message: message.slice(0, 160) });
}
