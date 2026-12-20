import { createHmac, randomUUID } from 'node:crypto';
import type { BillingEvent, BillingProvider, CheckoutInput } from '../billing.provider.ts';

interface FakeCheckout {
  input: CheckoutInput;
  customerId: string;
}

export class FakeBilling implements BillingProvider {
  readonly id = 'fake';
  readonly checkouts = new Map<string, FakeCheckout>();
  readonly canceled: string[] = [];

  constructor(
    private readonly apiBase: string,
    private readonly secret: Buffer,
  ) {}

  async createCheckout(input: CheckoutInput) {
    const token = randomUUID();
    this.checkouts.set(token, {
      input,
      customerId: input.customerId ?? `fake_cus_${randomUUID()}`,
    });
    return { url: `${this.apiBase}/v1/dev/billing/checkout/${token}` };
  }

  async createPortal(_customerId: string, returnUrl: string) {
    return { url: returnUrl };
  }

  async cancelSubscription(subscriptionId: string) {
    this.canceled.push(subscriptionId);
  }

  sign(body: string): string {
    return createHmac('sha256', this.secret).update(body).digest('hex');
  }

  parseWebhook(
    raw: Buffer,
    headers: Record<string, string | string[] | undefined>,
  ): BillingEvent | null {
    const body = raw.toString('utf8');
    if (headers['x-fake-signature'] !== this.sign(body)) return null;
    return JSON.parse(body) as BillingEvent;
  }
}
