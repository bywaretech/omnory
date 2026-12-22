export interface AutoBackupConfig {
  enabled: boolean;
  /** Local times of day, "HH:MM", sorted and unique. */
  times: string[];
  onStart: boolean;
  /** How many scheduled copies to keep in the folder. */
  keep: number;
  /** Epoch ms of the last successful scheduled or startup backup. */
  lastRun: number | null;
}

export const DEFAULT_AUTO_BACKUP: AutoBackupConfig = {
  enabled: false,
  times: ['07:00'],
  onStart: true,
  keep: 14,
  lastRun: null,
};

export const KEEP_OPTIONS = [3, 7, 14, 30, 60, 90] as const;
export const MAX_TIMES = 24;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function normalizeTimes(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const valid = input.filter((v): v is string => typeof v === 'string' && TIME.test(v));
  return [...new Set(valid)].sort().slice(0, MAX_TIMES);
}

export function parseConfig(raw: unknown): AutoBackupConfig {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const times = 'times' in value ? normalizeTimes(value['times']) : DEFAULT_AUTO_BACKUP.times;
  const keep = value['keep'];
  const lastRun = value['lastRun'];
  return {
    enabled: value['enabled'] === true,
    times,
    onStart:
      value['onStart'] === undefined ? DEFAULT_AUTO_BACKUP.onStart : value['onStart'] === true,
    keep:
      typeof keep === 'number' && Number.isInteger(keep) && keep >= 1 && keep <= 1000
        ? keep
        : DEFAULT_AUTO_BACKUP.keep,
    lastRun:
      typeof lastRun === 'number' && Number.isFinite(lastRun) && lastRun > 0 ? lastRun : null,
  };
}

function slotAt(day: Date, time: string): number {
  const [h, m] = time.split(':').map(Number) as [number, number];
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m, 0, 0).getTime();
}

/** The most recent scheduled moment that is not in the future (today, else yesterday). */
export function latestSlot(times: string[], now: Date): number | null {
  if (times.length === 0) return null;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  let best: number | null = null;
  for (const day of [yesterday, now])
    for (const time of times) {
      const slot = slotAt(day, time);
      if (slot <= now.getTime() && (best === null || slot > best)) best = slot;
    }
  return best;
}

/** The next scheduled moment after `now`, for display. */
export function nextSlot(times: string[], now: Date): number | null {
  if (times.length === 0) return null;
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  let best: number | null = null;
  for (const day of [now, tomorrow])
    for (const time of times) {
      const slot = slotAt(day, time);
      if (slot > now.getTime() && (best === null || slot < best)) best = slot;
    }
  return best;
}

/**
 * A backup is due when a scheduled moment has passed since the last successful run. This also
 * covers the app having been closed at the scheduled time: the missed backup runs once on the
 * next launch instead of being lost.
 */
export function isDue(config: AutoBackupConfig, now: Date): boolean {
  if (!config.enabled) return false;
  const slot = latestSlot(config.times, now);
  if (slot === null) return false;
  return config.lastRun === null || config.lastRun < slot;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function autoBackupName(date: Date): string {
  return `omnory-auto-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}.omnory`;
}

const NAME = /^omnory-auto-\d{4}-\d{2}-\d{2}-\d{4}\.omnory$/;
export const isAutoBackupName = (name: string): boolean => NAME.test(name);

/** Names to delete so that only the newest `keep` scheduled copies remain. */
export function namesToPrune(names: Iterable<string>, keep: number): string[] {
  return [...names].filter(isAutoBackupName).sort().reverse().slice(Math.max(1, keep));
}
