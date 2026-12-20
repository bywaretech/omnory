export function registerServiceWorker(): void {
  if (
    !import.meta.env.PROD ||
    !('serviceWorker' in navigator) ||
    '__TAURI_INTERNALS__' in globalThis
  )
    return;
  if (
    location.protocol !== 'https:' &&
    location.hostname !== 'localhost' &&
    location.hostname !== '127.0.0.1'
  )
    return;
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
  });
}
