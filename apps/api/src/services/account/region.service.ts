import { isIP } from 'node:net';
import { readFileSync } from 'node:fs';
import { Reader, type CountryResponse } from 'maxmind';
import { COUNTRIES, type RegionPolicy } from '../../core/account-settings.ts';
import { badRequest, forbidden, unavailable } from '../../core/errors.ts';
import type { UnitOfWork } from '../../repositories/index.ts';

export type CountryLookup = (ip: string) => string | null;

export function countryLookup(path: string | undefined): CountryLookup | null {
  if (!path) return null;
  const reader = new Reader<CountryResponse>(readFileSync(path));
  return (ip) => reader.get(ip)?.country?.iso_code ?? null;
}

export class RegionService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly lookup: CountryLookup | null,
  ) {}

  country(ip: string): string | null {
    const normalized = ip.replace(/^::ffff:/, '');
    if (!isIP(normalized) || !this.lookup) return null;
    try {
      const country = this.lookup(normalized);
      return country && COUNTRIES.includes(country) ? country : null;
    } catch {
      return null;
    }
  }

  async settings(accountId: string, ip: string) {
    const row = await this.uow.repos.accounts.findById(accountId);
    if (!row) throw forbidden('unauthorized');
    return {
      loginCountries: row.login_countries,
      backupCountries: row.backup_countries,
      currentCountry: this.country(ip),
      available: Boolean(this.lookup),
      countries: COUNTRIES,
    };
  }

  async update(accountId: string, policy: RegionPolicy, ip: string) {
    const restricted = policy.loginCountries.length > 0 || policy.backupCountries.length > 0;
    if (restricted && !this.lookup) throw unavailable('geo_unavailable');
    const current = this.country(ip);
    if (restricted && !current) throw badRequest('country_unknown');
    if (policy.loginCountries.length && !policy.loginCountries.includes(current!))
      throw badRequest('region_lockout');
    await this.uow.repos.accounts.updatePolicy(accountId, policy);
    return this.settings(accountId, ip);
  }

  async assertAllowed(accountId: string, purpose: 'login' | 'backup', ip: string) {
    const row = await this.uow.repos.accounts.findById(accountId);
    if (!row) throw forbidden('unauthorized');
    const allowed = purpose === 'login' ? row.login_countries : row.backup_countries;
    this.assertCountry(allowed, purpose, ip);
  }

  assertCountry(allowed: readonly string[], purpose: 'login' | 'backup', ip: string) {
    if (!allowed.length) return;
    const country = this.country(ip);
    if (!country || !allowed.includes(country))
      throw forbidden(purpose === 'login' ? 'login_region_blocked' : 'backup_region_blocked');
  }

  async assertVault(vaultId: string, ip: string) {
    const owners = await this.uow.repos.vaultOwners.accountIds(vaultId);
    for (const id of owners) await this.assertAllowed(id, 'backup', ip);
  }
}
