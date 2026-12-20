import type { PlatformCapabilities } from './types';

export function detectOs(): PlatformCapabilities['os'] {
  const nav = globalThis.navigator as Navigator & { userAgentData?: { platform?: string } };
  const source = (
    nav?.userAgentData?.platform ??
    nav?.platform ??
    nav?.userAgent ??
    ''
  ).toLowerCase();
  if (source.includes('mac') || source.includes('iphone') || source.includes('ipad')) return 'mac';
  if (source.includes('win')) return 'windows';
  if (source.includes('linux') || source.includes('x11')) return 'linux';
  return 'other';
}

export function isTauri(): boolean {
  return typeof globalThis !== 'undefined' && '__TAURI_INTERNALS__' in globalThis;
}
