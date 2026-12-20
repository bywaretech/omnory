import { useMemo } from 'react';
import { create } from 'zustand';
import { type Locale, loadLocale, type MessageKey, messages, type Params, translate } from './core';

export * from './core';

interface I18nState {
  locale: Locale;
  setLocale: (locale: Locale) => void;
}

let requested: Locale | null = null;

export const useI18nStore = create<I18nState>((set) => ({
  locale: 'pt-BR',
  setLocale: (locale) => {
    requested = locale;
    void loadLocale(locale).then(
      () => {
        if (requested !== locale) return;
        document.documentElement.lang = locale;
        set({ locale });
      },
      () => undefined,
    );
  },
}));

export function useT() {
  const locale = useI18nStore((s) => s.locale);
  return useMemo(() => {
    const t = (key: MessageKey, params?: Params) => translate(locale, key, params);
    return Object.assign(t, { locale, m: messages(locale) });
  }, [locale]);
}

export type T = ReturnType<typeof useT>;
