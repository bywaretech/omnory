import type { Tier } from '@omnory/domain';
import type { AccountState } from '../account/manager';

/** The cloud column someone is in. Local features never depend on it. */
export function tierOf(state: AccountState): Tier {
  if (state.phase !== 'signed-in' && state.phase !== 'offline') return 'local';
  const plan = state.account?.plan;
  if (!plan || plan.id === 'free') return 'account';
  return (plan.tier ?? 'pro') === 'pro' ? 'pro' : 'account';
}
