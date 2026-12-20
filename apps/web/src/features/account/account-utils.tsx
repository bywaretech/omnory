import { ApiError } from '@omnory/api-client';
import { useT } from '../../i18n';
type T = ReturnType<typeof useT>;

export function accountError(t: T, error: unknown): string {
  const code =
    error instanceof ApiError
      ? error.code
      : error instanceof Error && error.name === 'InvalidStateError'
        ? 'passkey_exists'
        : error instanceof Error && error.name !== 'TypeError' && error.name !== 'Error'
          ? 'passkey_failed'
          : 'network_error';
  return code in t.m.account.errors
    ? t(`account.errors.${code as keyof T['m']['account']['errors']}`)
    : t('account.errors.generic', { code });
}

function legalUrls(locale: string): { terms: string; privacy: string } {
  return locale.startsWith('en')
    ? { terms: '/legal/terms.html', privacy: '/legal/privacy.html' }
    : { terms: '/legal/termos.html', privacy: '/legal/privacidade.html' };
}

export function LegalLinks() {
  const t = useT();
  const urls = legalUrls(t.locale);
  return (
    <p className="ui-hint account-legal">
      <a href={urls.terms} target="_blank" rel="noopener noreferrer">
        {t('account.terms')}
      </a>
      {' · '}
      <a href={urls.privacy} target="_blank" rel="noopener noreferrer">
        {t('account.privacy')}
      </a>
    </p>
  );
}
