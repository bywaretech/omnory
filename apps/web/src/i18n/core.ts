import { ptBR } from './pt-BR';

export type Messages = typeof ptBR;
export type Locale = 'pt-BR' | 'en-US';
export const LOCALES: readonly { id: Locale; label: string }[] = [
  { id: 'pt-BR', label: 'Português (Brasil)' },
  { id: 'en-US', label: 'English (US)' },
];

type Plural = { one: string; other: string };
type Leaves<T, P extends string = ''> = {
  [K in keyof T & (string | number)]: T[K] extends string
    ? `${P}${K}`
    : T[K] extends Plural
      ? `${P}${K}`
      : T[K] extends readonly unknown[]
        ? never
        : Leaves<T[K], `${P}${K}.`>;
}[keyof T & (string | number)];

export type MessageKey = Leaves<Messages>;
export type Params = Record<string, string | number>;

const catalogs: Partial<Record<Locale, Messages>> = { 'pt-BR': ptBR };
const loaders: Record<Locale, () => Promise<Messages>> = {
  'pt-BR': async () => ptBR,
  'en-US': () => import('./en-US').then((m) => m.enUS),
};
const pending = new Map<Locale, Promise<void>>();

export function loadLocale(locale: Locale): Promise<void> {
  if (catalogs[locale]) return Promise.resolve();
  let task = pending.get(locale);
  if (!task) {
    task = loaders[locale]().then((loaded) => {
      catalogs[locale] = loaded;
    });
    task.catch(() => pending.delete(locale));
    pending.set(locale, task);
  }
  return task;
}

const dates = new Map<string, Intl.DateTimeFormat>();
const relatives = new Map<Locale, Intl.RelativeTimeFormat>();

function dateFormat(locale: Locale, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let format = dates.get(key);
  if (!format) dates.set(key, (format = new Intl.DateTimeFormat(locale, options)));
  return format;
}

const relative = (locale: Locale) =>
  cached(relatives, locale, () => new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }));

const plurals = new Map<Locale, Intl.PluralRules>();
const numbers = new Map<Locale, Intl.NumberFormat>();
const cached = <V>(map: Map<Locale, V>, locale: Locale, make: () => V): V => {
  let value = map.get(locale);
  if (!value) map.set(locale, (value = make()));
  return value;
};

export function detectLocale(): Locale {
  const lang = (globalThis.navigator?.language ?? 'pt-BR').toLowerCase();
  return lang.startsWith('pt') ? 'pt-BR' : 'en-US';
}

function lookup(messages: Messages, key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      messages,
    );
}

function interpolate(template: string, params?: Params): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

export function translate(locale: Locale, key: MessageKey, params?: Params): string {
  const value = lookup(catalogs[locale] ?? ptBR, key) ?? lookup(ptBR, key);
  if (typeof value === 'string') return interpolate(value, params);
  if (value && typeof value === 'object' && 'other' in value) {
    const count = Number(params?.['count'] ?? 0);
    const rule = cached(plurals, locale, () => new Intl.PluralRules(locale)).select(count);
    const plural = value as Plural;
    return interpolate(rule === 'one' ? plural.one : plural.other, {
      ...params,
      count: formatNumber(locale, count),
    });
  }
  return key;
}

export function messages(locale: Locale): Messages {
  return catalogs[locale] ?? ptBR;
}

function formatNumber(locale: Locale, value: number): string {
  return cached(numbers, locale, () => new Intl.NumberFormat(locale)).format(value);
}

export function formatBytes(locale: Locale, bytes: number): string {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: units[unit],
    unitDisplay: 'short',
    maximumFractionDigits: value >= 10 || unit === 0 ? 0 : 1,
  }).format(value);
}

export function formatDateTime(locale: Locale, at: number): string {
  return dateFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(at);
}

export function formatRelative(locale: Locale, at: number, now = Date.now()): string {
  const diff = at - now;
  const abs = Math.abs(diff);
  const rtf = relative(locale);
  if (abs < 45_000) return translate(locale, 'time.justNow');
  if (abs < 3_600_000) return rtf.format(Math.round(diff / 60_000), 'minute');
  if (abs < 86_400_000) return rtf.format(Math.round(diff / 3_600_000), 'hour');
  if (abs < 7 * 86_400_000) return rtf.format(Math.round(diff / 86_400_000), 'day');
  return dateFormat(locale, { dateStyle: 'medium' }).format(at);
}

export function formatDue(locale: Locale, at: number, now = Date.now()): string {
  const day = (d: number) => {
    const x = new Date(d);
    return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  };
  const diffDays = Math.round((day(at) - day(now)) / 86_400_000);
  const date = new Date(at);
  const hasTime = date.getHours() !== 0 || date.getMinutes() !== 0;
  const time = hasTime ? dateFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(at) : '';
  let label: string;
  if (Math.abs(diffDays) <= 1) {
    label = relative(locale).format(diffDays, 'day');
  } else if (diffDays > 1 && diffDays < 7) {
    label = dateFormat(locale, { weekday: 'short' }).format(at);
  } else {
    label = dateFormat(locale, { day: 'numeric', month: 'short' }).format(at);
  }
  return time ? `${label} ${time}` : label;
}
