/**
 * Which cloud column a person is in. Every feature that runs on the device is available to all
 * tiers; tiers only differ in what the sync server stores for them (see the API plan limits).
 */
export type Tier = 'local' | 'account' | 'pro';

export interface LocalLimits {
  workspaces: number;
  revisions: number;
  organizerLayouts: number;
}

/** Soft limits that keep local data bounded. They are the same for everyone. */
export const LOCAL_LIMITS: LocalLimits = {
  workspaces: Number.POSITIVE_INFINITY,
  revisions: 500,
  organizerLayouts: 100,
};
