const isMac = () =>
  /mac|iphone|ipad/i.test(globalThis.navigator?.platform ?? globalThis.navigator?.userAgent ?? '');

const MAC: Record<string, string> = {
  mod: '⌘',
  shift: '⇧',
  alt: '⌥',
  ctrl: '⌃',
  enter: '↵',
  backspace: '⌫',
  delete: '⌦',
  escape: 'Esc',
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  space: 'Space',
};
const OTHER: Record<string, string> = {
  mod: 'Ctrl',
  shift: 'Shift',
  alt: 'Alt',
  ctrl: 'Ctrl',
  enter: 'Enter',
  backspace: 'Backspace',
  delete: 'Del',
  escape: 'Esc',
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  space: 'Space',
};

export function shortcutParts(shortcut: string): string[] {
  const table = isMac() ? MAC : OTHER;
  return shortcut.split('+').map((part) => {
    const key = part.trim().toLowerCase();
    return table[key] ?? (key.length === 1 ? key.toUpperCase() : part);
  });
}

export function shortcutLabel(shortcut: string): string {
  return shortcutParts(shortcut).join(isMac() ? '' : '+');
}

export function matchesShortcut(event: KeyboardEvent, shortcut: string): boolean {
  const parts = shortcut.toLowerCase().split('+');
  const key = parts.at(-1)!;
  const mod = parts.includes('mod');
  const wantsMeta = mod && isMac();
  const wantsCtrl = (mod && !isMac()) || parts.includes('ctrl');
  if (event.metaKey !== wantsMeta || event.ctrlKey !== wantsCtrl) return false;
  if (event.shiftKey !== parts.includes('shift')) return false;
  if (event.altKey !== parts.includes('alt')) return false;
  const pressed = event.key.toLowerCase();
  if (key === 'space') return event.code === 'Space';
  if (/^[0-9]$/.test(key)) return event.code === `Digit${key}` || pressed === key;
  if (/^[a-z]$/.test(key)) return event.code === `Key${key.toUpperCase()}` || pressed === key;
  return pressed === key;
}

export const platformIsMac = isMac;
