import { describe, expect, it } from 'vitest';
import {
  autoBackupName,
  DEFAULT_AUTO_BACKUP,
  isAutoBackupName,
  isDue,
  latestSlot,
  namesToPrune,
  nextSlot,
  normalizeTimes,
  parseConfig,
} from './auto-backup-schedule';

const at = (h: number, m = 0, day = 10) => new Date(2026, 2, day, h, m, 0, 0);
const config = (patch = {}) => ({
  ...DEFAULT_AUTO_BACKUP,
  enabled: true,
  times: ['07:00', '08:00', '09:00'],
  ...patch,
});

describe('auto backup schedule', () => {
  it('normalizes times: valid only, unique, sorted', () => {
    expect(normalizeTimes(['09:00', '07:00', '07:00', '25:00', 'x', 7])).toEqual([
      '07:00',
      '09:00',
    ]);
    expect(normalizeTimes('nope')).toEqual([]);
  });

  it('finds the latest and next slot, crossing midnight', () => {
    const times = ['07:00', '08:00', '09:00'];
    expect(latestSlot(times, at(8, 30))).toBe(at(8).getTime());
    expect(latestSlot(times, at(6, 0))).toBe(at(9, 0, 9).getTime());
    expect(nextSlot(times, at(8, 30))).toBe(at(9).getTime());
    expect(nextSlot(times, at(10, 0))).toBe(at(7, 0, 11).getTime());
    expect(latestSlot([], at(8))).toBeNull();
  });

  it('is due once a slot passed since the last run', () => {
    const c = config({ lastRun: at(8, 1).getTime() });
    expect(isDue(c, at(8, 30))).toBe(false);
    expect(isDue(c, at(9, 0))).toBe(true);
    expect(isDue({ ...c, enabled: false }, at(9, 0))).toBe(false);
    expect(isDue(config({ times: [] }), at(9, 0))).toBe(false);
  });

  it('catches up a missed slot after the app was closed, only once', () => {
    const c = config({ lastRun: at(9, 0, 8).getTime() });
    expect(isDue(c, at(10, 0))).toBe(true);
    expect(isDue({ ...c, lastRun: at(10, 0).getTime() }, at(10, 1))).toBe(false);
  });

  it('parses stored config defensively', () => {
    expect(parseConfig(null)).toEqual(DEFAULT_AUTO_BACKUP);
    expect(
      parseConfig({ enabled: true, times: ['bad'], keep: 0, lastRun: 'x', onStart: false }),
    ).toEqual({
      enabled: true,
      times: [],
      onStart: false,
      keep: 14,
      lastRun: null,
    });
  });

  it('names files so they sort chronologically and prunes only its own', () => {
    expect(autoBackupName(at(7, 5))).toBe('omnory-auto-2026-03-10-0705.omnory');
    expect(isAutoBackupName('omnory-auto-2026-03-10-0705.omnory')).toBe(true);
    expect(isAutoBackupName('omnory-backup-2026-03-10.omnory')).toBe(false);
    const names = [
      'omnory-auto-2026-03-08-0700.omnory',
      'omnory-auto-2026-03-10-0700.omnory',
      'omnory-auto-2026-03-09-0700.omnory',
      'omnory-backup-2026-01-01.omnory',
      'notes.txt',
    ];
    expect(namesToPrune(names, 2)).toEqual(['omnory-auto-2026-03-08-0700.omnory']);
    expect(namesToPrune(names, 0)).toHaveLength(2);
  });
});
