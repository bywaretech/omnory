import { useEffect } from 'react';
import { useUi } from '../state/ui';
import type { AppServices } from './services';

export function useDesktopLinks(services: AppServices) {
  useEffect(() => {
    if (services.platform.capabilities.kind !== 'desktop') return;
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      const anchor = (event.target as Element | null)?.closest?.('a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;
      const href = anchor.getAttribute('href') ?? '';
      if (href.startsWith('#')) return;
      let url: URL;
      try {
        url = new URL(href, location.href);
      } catch {
        return;
      }
      if (url.origin === location.origin) {
        if (/^\/legal\/[a-z-]+\.html$/.test(url.pathname)) {
          event.preventDefault();
          useUi.getState().openDialog({
            type: 'document',
            src: url.pathname,
            title: (anchor.textContent ?? '').trim().slice(0, 80),
          });
        }
        return;
      }
      event.preventDefault();
      void services.platform.openExternal(url.href);
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [services]);
}
