import type { Limits } from './plans.ts';

export interface SeatRow {
  shareId: string | null;
  accountId: string | null;
  deviceId: string;
}

export type Admission =
  | { ok: true; reclaim: boolean }
  | { ok: false; code: 'device_limit' | 'people_limit'; limit: number };

const open: Admission = { ok: true, reclaim: false };
const replacing: Admission = { ok: true, reclaim: true };

const denied = (code: 'device_limit' | 'people_limit', limit: number): Admission => ({
  ok: false,
  code,
  limit,
});

const guestKey = (row: SeatRow) => row.accountId ?? row.deviceId;

export function countPeople(rows: readonly SeatRow[]): number {
  return 1 + new Set(rows.filter((row) => row.shareId !== null).map(guestKey)).size;
}

export function admitOwner(rows: readonly SeatRow[], limits: Limits): Admission {
  const used =
    limits.people === undefined ? rows.length : rows.filter((r) => r.shareId === null).length;
  return used < limits.devices ? open : denied('device_limit', limits.devices);
}

export function admitGuest(
  rows: readonly SeatRow[],
  limits: Limits,
  accountId: string | null,
): Admission {
  const mine = accountId
    ? rows.filter((row) => row.shareId !== null && row.accountId === accountId).length
    : 0;
  if (limits.people === undefined) {
    if (rows.length < limits.devices) return open;
    return rows.length === limits.devices && mine > 0
      ? replacing
      : denied('device_limit', limits.devices);
  }
  if (mine > 0) {
    if (mine < limits.devices) return open;
    return mine === limits.devices ? replacing : denied('device_limit', limits.devices);
  }
  return countPeople(rows) < limits.people ? open : denied('people_limit', limits.people);
}
