import type { Db } from '../../infra/database/database.ts';
import { type Repositories, repositories } from '../repositories.ts';

export class UnitOfWork {
  readonly repos: Repositories;

  constructor(private readonly db: Db) {
    this.repos = repositories(db);
  }

  transaction<T>(fn: (repos: Repositories) => Promise<T>): Promise<T> {
    return this.db.tx((q) => fn(repositories(q)));
  }

  ping(): Promise<unknown> {
    return this.db.one('SELECT 1');
  }
}
