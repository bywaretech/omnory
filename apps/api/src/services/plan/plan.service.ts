import type { Plan, PlanCatalog } from '../../domain/plans.ts';
import type { BillingProvider } from '../../infra/billing/billing.provider.ts';
import type { Repositories } from '../../repositories/index.ts';

interface PublicPlan {
  id: string;
  name: string;
  limits: Plan['limits'];
  priceLabel: string | null;
  purchasable: boolean;
  tier: 'account' | 'pro';
}

export class PlanService {
  constructor(
    readonly catalog: PlanCatalog,
    private readonly billing: BillingProvider | null,
  ) {}

  get billingEnabled(): boolean {
    return Boolean(this.billing) && this.catalog.enabled;
  }

  async effectiveFor(repos: Repositories, accountId: string, now: number): Promise<Plan> {
    return this.catalog.effective(await repos.subscriptions.findByAccount(accountId), now);
  }

  toPublic(plan: Plan): PublicPlan {
    return {
      id: plan.id,
      name: plan.name,
      limits: plan.limits,
      priceLabel: plan.priceLabel,
      purchasable: Boolean(this.billing && plan.prices[this.billing.id]),
      tier: plan.tier ?? (plan.id === 'free' ? 'account' : 'pro'),
    };
  }

  list() {
    return {
      enabled: this.catalog.enabled,
      billing: this.billing?.id ?? null,
      plans: this.catalog.enabled ? this.catalog.plans.map((p) => this.toPublic(p)) : [],
    };
  }
}
