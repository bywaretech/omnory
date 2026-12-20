import type { Profile, RegionPolicy } from '../../core/account-settings.ts';
import type { Queryable } from '../../infra/database/database.ts';

interface AccountRow {
  id: string;
  email: string;
  created_at: number;
  display_name: string;
  avatar: string | null;
  login_countries: string[];
  backup_countries: string[];
}

export class AccountRepository {
  constructor(private readonly q: Queryable) {}

  findById(id: string): Promise<AccountRow | null> {
    return this.q.one(
      'SELECT id, email, created_at, display_name, avatar, login_countries, backup_countries FROM accounts WHERE id = $1',
      [id],
    );
  }

  findByEmail(email: string): Promise<AccountRow | null> {
    return this.q.one(
      'SELECT id, email, created_at, display_name, avatar, login_countries, backup_countries FROM accounts WHERE email = $1',
      [email],
    );
  }

  async create(id: string, email: string, now: number): Promise<AccountRow> {
    return (await this.q.one<AccountRow>(
      'INSERT INTO accounts (id, email, created_at) VALUES ($1, $2, $3) RETURNING id, email, created_at, display_name, avatar, login_countries, backup_countries',
      [id, email, now],
    ))!;
  }

  async updateProfile(id: string, profile: Profile): Promise<void> {
    await this.q.query('UPDATE accounts SET display_name = $2, avatar = $3 WHERE id = $1', [
      id,
      profile.name,
      profile.avatar,
    ]);
  }

  async updatePolicy(id: string, policy: RegionPolicy): Promise<void> {
    await this.q.query(
      'UPDATE accounts SET login_countries = $2, backup_countries = $3 WHERE id = $1',
      [id, policy.loginCountries, policy.backupCountries],
    );
  }

  async lock(id: string): Promise<void> {
    await this.q.query('SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE', [id]);
  }

  async delete(id: string): Promise<void> {
    await this.q.query('DELETE FROM accounts WHERE id = $1', [id]);
  }

  async count(): Promise<number> {
    return (await this.q.one<{ n: number }>('SELECT count(*) AS n FROM accounts'))?.n ?? 0;
  }
}
