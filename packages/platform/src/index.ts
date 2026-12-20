import { isTauri } from './detect';
import type { Platform } from './types';

export * from './detect';
export type * from './types';
export { parseSafeUrlForPlatform } from './url';

export async function createPlatform(): Promise<Platform> {
  if (isTauri()) {
    const { createTauriPlatform } = await import('./tauri');
    return createTauriPlatform();
  }
  const { createWebPlatform } = await import('./web');
  return createWebPlatform();
}

export async function nativeRecordDriver(namespace = 'default') {
  const { createNativeRecordDriver } = await import('./native-storage');
  return createNativeRecordDriver(namespace);
}
