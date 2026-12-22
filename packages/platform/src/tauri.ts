import { invoke } from '@tauri-apps/api/core';
import { detectOs } from './detect';
import type { Platform } from './types';
import { parseSafeUrlForPlatform } from './url';

const encodeKey = (key: Uint8Array) => btoa(String.fromCharCode(...key));
const decodeKey = (value: string) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));

export function createTauriPlatform(): Platform {
  return {
    capabilities: {
      kind: 'desktop',
      os: detectOs(),
      nativeSaveDialog: true,
      persistentStorage: true,
      serviceWorker: false,
      globalShortcut: true,
    },
    setUiLocale: (locale) => invoke('set_ui_locale', { locale }),
    saveFile: async (request) => {
      const saved = await invoke<boolean>('save_file', request.data, {
        headers: { 'x-omnory-name': encodeURIComponent(request.suggestedName) },
      });
      return saved ? 'saved' : 'cancelled';
    },
    openExternal: async (url) => {
      const safe = parseSafeUrlForPlatform(url);
      if (!safe) return false;
      await invoke('open_external', { url: safe });
      return true;
    },
    storageInfo: async () => {
      const estimate = await navigator.storage?.estimate?.().catch(() => null);
      return { persisted: true, usage: estimate?.usage ?? null, quota: estimate?.quota ?? null };
    },
    requestPersistence: async () => true,
    notify: async (title, body) => {
      try {
        await invoke('notify', { title: title.slice(0, 120), body: body.slice(0, 400) });
        return true;
      } catch {
        return false;
      }
    },
    notificationsAllowed: async () => true,
    vaultKeys: {
      store: (workspace, key) => invoke('vault_key_store', { workspace, key: encodeKey(key) }),
      load: async (workspace) => {
        const key = await invoke<string | null>('vault_key_load', { workspace });
        return key ? decodeKey(key) : null;
      },
      forget: (workspace) => invoke('vault_key_forget', { workspace }),
    },
    backupFolder: {
      get: () => invoke<string | null>('backup_folder_get'),
      choose: () => invoke<string | null>('backup_folder_choose'),
      clear: () => invoke('backup_folder_clear'),
      write: async (name, data, keep) => {
        await invoke('backup_write', data, {
          headers: { 'x-omnory-name': encodeURIComponent(name), 'x-omnory-keep': String(keep) },
        });
      },
    },
    setCaptureShortcut: async (accelerator) => {
      try {
        await invoke('set_capture_shortcut', { accelerator });
        return { ok: true };
      } catch (error) {
        return { ok: false, reason: String(error).slice(0, 120) };
      }
    },
  };
}
