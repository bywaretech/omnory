import { parseSafeUrlForPlatform } from './url';
import { detectOs } from './detect';
import type { Platform, SaveOutcome, SaveRequest, StorageInfo } from './types';

interface SavePickerWindow {
  showSaveFilePicker?: (options: {
    suggestedName?: string;
    types?: { description?: string; accept: Record<string, string[]> }[];
  }) => Promise<FileSystemFileHandle>;
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot) : '';
}

async function saveWithPicker(
  request: SaveRequest,
  picker: NonNullable<SavePickerWindow['showSaveFilePicker']>,
): Promise<SaveOutcome> {
  let handle: FileSystemFileHandle;
  try {
    const ext = extensionOf(request.suggestedName);
    const mime = request.mime.split(';')[0]!;
    handle = await picker({
      suggestedName: request.suggestedName,
      types: ext ? [{ accept: { [mime]: [ext] } }] : undefined,
    });
  } catch (error) {
    if ((error as DOMException).name === 'AbortError') return 'cancelled';
    throw error;
  }
  const writable = await handle.createWritable();
  try {
    await writable.write(request.data as BufferSource);
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => undefined);
    throw error;
  }
  return 'saved';
}

function saveWithAnchor(request: SaveRequest): SaveOutcome {
  const url = URL.createObjectURL(new Blob([request.data as BlobPart], { type: request.mime }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = request.suggestedName;
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return 'saved';
}

export function createWebPlatform(): Platform {
  const picker = (window as unknown as SavePickerWindow).showSaveFilePicker;
  return {
    capabilities: {
      kind: 'web',
      os: detectOs(),
      nativeSaveDialog: typeof picker === 'function',
      persistentStorage: typeof navigator.storage?.persist === 'function',
      serviceWorker: 'serviceWorker' in navigator,
      globalShortcut: false,
    },
    saveFile: (request) =>
      picker
        ? saveWithPicker(request, picker.bind(window))
        : Promise.resolve(saveWithAnchor(request)),
    openExternal: async (url) => {
      const safe = parseSafeUrlForPlatform(url);
      if (!safe) return false;
      const opened = window.open(safe, '_blank', 'noopener,noreferrer');
      if (opened) opened.opener = null;
      return true;
    },
    storageInfo: async (): Promise<StorageInfo> => {
      const [persisted, estimate] = await Promise.all([
        navigator.storage?.persisted?.().catch(() => null) ?? null,
        navigator.storage?.estimate?.().catch(() => null) ?? null,
      ]);
      return { persisted, usage: estimate?.usage ?? null, quota: estimate?.quota ?? null };
    },
    requestPersistence: async () =>
      (await navigator.storage?.persist?.().catch(() => false)) ?? false,
    setCaptureShortcut: async () => ({ ok: false, reason: 'unsupported' }),
    notify: async (title, body) => {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted')
        return false;
      try {
        new Notification(title.slice(0, 120), { body: body.slice(0, 400) });
        return true;
      } catch {
        return false;
      }
    },
    notificationsAllowed: async (request) => {
      if (typeof Notification === 'undefined') return false;
      if (Notification.permission === 'granted') return true;
      if (!request || Notification.permission === 'denied') return false;
      try {
        return (await Notification.requestPermission()) === 'granted';
      } catch {
        return false;
      }
    },
  };
}
