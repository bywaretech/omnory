export function parseApiUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) return null;
    if (url.username || url.password || url.search || url.hash) return null;
    return url.toString().replace(/\/$/, '');
  } catch {
    return null;
  }
}

export const configuredApiUrl = (): string | null =>
  parseApiUrl(import.meta.env['VITE_OMNORY_API_URL']);

export function apiBaseUrl(): string {
  return configuredApiUrl() ?? `${location.origin}/api`;
}

export function isApiUrl(url: string): boolean {
  return url === apiBaseUrl();
}
