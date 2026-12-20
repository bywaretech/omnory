export interface Limits {
  storageBytes: number;
  devices: number;
  people?: number;
  fileBytes: number;
  retentionDays: number;
}

export interface Plan {
  id: string;
  name: string;
  tier?: 'account' | 'pro';
  limits: Limits;
  priceLabel: string | null;
  prices: Record<string, string>;
}

export type SubscriptionStatus =
  'active' | 'trialing' | 'past_due' | 'unpaid' | 'canceled' | 'incomplete' | 'incomplete_expired';

export interface SubscriptionRow {
  plan_id: string;
  status: SubscriptionStatus;
  past_due_since: number | null;
  current_period_end: number | null;
}

const MiB = 1024 * 1024;
const GiB = 1024 * MiB;
const GRACE_MS = 7 * 24 * 60 * 60_000;
export const FREE_PLAN = 'free';

const DEFAULT_PLANS: Plan[] = [
  {
    id: 'free',
    name: 'Free',
    limits: {
      storageBytes: 1 * GiB,
      people: 3,
      devices: 5,
      fileBytes: 25 * MiB,
      retentionDays: 7,
    },
    priceLabel: null,
    prices: {},
  },
  {
    id: 'pro',
    name: 'Pro',
    limits: {
      storageBytes: 100 * GiB,
      people: 10,
      devices: 10,
      fileBytes: 512 * MiB,
      retentionDays: 30,
    },
    priceLabel: null,
    prices: {},
  },
];

const SELF_HOSTED: Plan = {
  id: 'self-hosted',
  name: 'Self-hosted',
  limits: {
    storageBytes: Number.MAX_SAFE_INTEGER,
    devices: 1000,
    fileBytes: 2 * GiB,
    retentionDays: 30,
  },
  priceLabel: null,
  prices: {},
};

export class PlanCatalog {
  private readonly byId: Map<string, Plan>;

  constructor(
    readonly plans: Plan[],
    readonly enabled: boolean,
  ) {
    if (enabled && !plans.some((p) => p.id === FREE_PLAN))
      throw new Error('a free plan is required');
    this.byId = new Map(plans.map((p) => [p.id, p]));
  }

  get(id: string): Plan | undefined {
    return this.byId.get(id);
  }

  byPrice(provider: string, priceId: string): Plan | undefined {
    return this.plans.find((p) => p.prices[provider] === priceId);
  }

  effective(subscription: SubscriptionRow | null, now: number): Plan {
    if (!this.enabled) return SELF_HOSTED;
    const free = this.byId.get(FREE_PLAN)!;
    if (!subscription) return free;
    const plan = this.byId.get(subscription.plan_id) ?? free;
    switch (subscription.status) {
      case 'active':
      case 'trialing':
        return plan;
      case 'past_due':
        return subscription.past_due_since !== null && now - subscription.past_due_since < GRACE_MS
          ? plan
          : free;
      default:
        return free;
    }
  }
}

export function parsePlans(
  json: string | undefined,
  env: Record<string, string | undefined>,
  provider: string | null,
): Plan[] {
  const plans = json ? (JSON.parse(json) as Plan[]) : structuredClone(DEFAULT_PLANS);
  for (const plan of plans) {
    if (!/^[a-z0-9-]{2,32}$/.test(plan.id)) throw new Error(`invalid plan id ${plan.id}`);
    if (plan.tier !== undefined && plan.tier !== 'account' && plan.tier !== 'pro')
      throw new Error(`invalid tier for ${plan.id}`);
    const l = plan.limits;
    for (const v of [l.storageBytes, l.devices, l.fileBytes, l.retentionDays])
      if (!Number.isSafeInteger(v) || v < 0) throw new Error(`invalid limits for ${plan.id}`);
    if (l.people !== undefined && (!Number.isSafeInteger(l.people) || l.people < 1))
      throw new Error(`invalid limits for ${plan.id}`);
    plan.prices ??= {};
    plan.priceLabel ??=
      env[`OMNORY_PLAN_${plan.id.toUpperCase().replace(/-/g, '_')}_LABEL`] ?? null;
    const stripe = env[`STRIPE_PRICE_${plan.id.toUpperCase().replace(/-/g, '_')}`];
    if (stripe) plan.prices['stripe'] = stripe;
    if (provider === 'fake' && plan.id !== FREE_PLAN) plan.prices['fake'] ??= `fake_${plan.id}`;
  }
  return plans;
}
