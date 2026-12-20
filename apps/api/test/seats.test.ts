import { describe, expect, it } from 'vitest';
import { admitGuest, admitOwner, countPeople, type SeatRow } from '../src/domain/seats.ts';

const limits = { storageBytes: 1, fileBytes: 1, retentionDays: 1, devices: 2, people: 3 };
const owner = (deviceId: string): SeatRow => ({ shareId: null, accountId: null, deviceId });
const guest = (accountId: string | null, deviceId: string): SeatRow => ({
  shareId: 'share',
  accountId,
  deviceId,
});

describe('seats', () => {
  it('counts people, however many devices each one uses', () => {
    const rows = [owner('a'), owner('b'), guest('ana', 'c'), guest('ana', 'd'), guest(null, 'e')];
    expect(countPeople(rows)).toBe(3);
  });

  it('admits a new person only while there is room, and never charges the owner for guests', () => {
    const full = [owner('a'), guest('ana', 'b'), guest('bia', 'c')];
    expect(admitGuest(full, limits, 'caio')).toEqual({
      ok: false,
      code: 'people_limit',
      limit: 3,
    });
    expect(admitGuest(full, limits, null)).toMatchObject({ ok: false });
    expect(admitGuest(full, limits, 'ana')).toEqual({ ok: true, reclaim: false });
    expect(admitOwner(full, limits)).toEqual({ ok: true, reclaim: false });
  });

  it('limits devices per person, replacing a guest’s own oldest one', () => {
    const rows = [owner('a'), owner('b'), guest('ana', 'c'), guest('ana', 'd')];
    expect(admitOwner(rows, limits)).toEqual({ ok: false, code: 'device_limit', limit: 2 });
    expect(admitGuest(rows, limits, 'ana')).toEqual({ ok: true, reclaim: true });
  });

  it('keeps the single device total for plans that do not count people', () => {
    const plain = { ...limits, people: undefined };
    const rows = [owner('a'), guest('ana', 'b')];
    expect(admitOwner(rows, plain)).toMatchObject({ ok: false, code: 'device_limit' });
    expect(admitGuest(rows, plain, 'ana')).toEqual({ ok: true, reclaim: true });
    expect(admitGuest(rows, plain, 'bia')).toMatchObject({ ok: false, code: 'device_limit' });
  });
});
