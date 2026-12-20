import type { Metrics } from '../../core/metrics.ts';
import type { UnitOfWork } from '../../repositories/index.ts';

export class MetricsService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly metrics: Metrics,
  ) {}

  async render(): Promise<string> {
    const r = this.uow.repos;
    const totals = await r.vaults.totals();
    return this.metrics.render({
      accounts: await r.accounts.count(),
      vaults: totals?.vaults ?? 0,
      stored_bytes: totals?.stored_bytes ?? 0,
      devices: await r.devices.countAllActive(),
      paying_subscriptions: await r.subscriptions.countPaying(),
    });
  }
}
