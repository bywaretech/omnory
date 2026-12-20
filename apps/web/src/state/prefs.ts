import { create } from 'zustand';
import { detectLocale, type Locale, useI18nStore } from '../i18n';

export type ThemePref = 'system' | 'light' | 'dark' | 'hc-light' | 'hc-dark';
export type MotionPref = 'system' | 'reduce' | 'full';

interface Prefs {
  theme: ThemePref;
  motion: MotionPref;
  locale: Locale;
  grid: boolean;
  snap: boolean;
  minimap: boolean;
  captureShortcut: string | null;
  semantic: boolean;
  visual: boolean;
}

const KEY = 'omnory.prefs.v1';
const DEFAULTS: Prefs = {
  theme: 'system',
  motion: 'system',
  locale: detectLocale(),
  grid: true,
  snap: true,
  minimap: false,
  captureShortcut: null,
  semantic: false,
  visual: false,
};

function read(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    return {
      theme: ['system', 'light', 'dark', 'hc-light', 'hc-dark'].includes(parsed.theme as string)
        ? (parsed.theme as ThemePref)
        : DEFAULTS.theme,
      motion: ['system', 'reduce', 'full'].includes(parsed.motion as string)
        ? (parsed.motion as MotionPref)
        : DEFAULTS.motion,
      locale:
        parsed.locale === 'en-US' || parsed.locale === 'pt-BR' ? parsed.locale : DEFAULTS.locale,
      grid: typeof parsed.grid === 'boolean' ? parsed.grid : DEFAULTS.grid,
      snap: typeof parsed.snap === 'boolean' ? parsed.snap : DEFAULTS.snap,
      minimap: typeof parsed.minimap === 'boolean' ? parsed.minimap : DEFAULTS.minimap,
      captureShortcut:
        typeof parsed.captureShortcut === 'string' && parsed.captureShortcut.length <= 64
          ? parsed.captureShortcut
          : null,
      semantic: parsed.semantic === true,
      visual: parsed.visual === true,
    };
  } catch {
    return DEFAULTS;
  }
}

function apply(prefs: Prefs): void {
  const root = document.documentElement;
  if (prefs.theme === 'system') root.removeAttribute('data-theme');
  else root.dataset['theme'] = prefs.theme;
  if (prefs.motion === 'system') root.removeAttribute('data-motion');
  else root.dataset['motion'] = prefs.motion;
  useI18nStore.getState().setLocale(prefs.locale);
}

interface PrefsState extends Prefs {
  set: (patch: Partial<Prefs>) => void;
}

export const usePrefs = create<PrefsState>((set, get) => {
  const initial = read();
  apply(initial);
  return {
    ...initial,
    set: (patch) => {
      set(patch);
      const { set: _ignored, ...prefs } = get();
      apply(prefs);
      try {
        localStorage.setItem(KEY, JSON.stringify(prefs));
      } catch {
        /* storage blocked: preferences stay in memory */
      }
    },
  };
});

export function prefersReducedMotion(): boolean {
  const motion = usePrefs.getState().motion;
  if (motion === 'reduce') return true;
  if (motion === 'full') return false;
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}
