export interface Limits {
  storageBytes: number;
  devices: number;
  people?: number;
  fileBytes: number;
  retentionDays: number;
}

export interface PublicPlan {
  id: string;
  name: string;
  limits: Limits;
  priceLabel: string | null;
  purchasable: boolean;
  tier?: 'account' | 'pro';
}

export interface PlansResponse {
  enabled: boolean;
  billing: string | null;
  plans: PublicPlan[];
}

export type SubscriptionStatus =
  'active' | 'trialing' | 'past_due' | 'unpaid' | 'canceled' | 'incomplete' | 'incomplete_expired';

export interface AccountProfile {
  name: string;
  avatar: string | null;
}
export interface RegionPolicy {
  loginCountries: string[];
  backupCountries: string[];
}
export interface AccessSettings extends RegionPolicy {
  currentCountry: string | null;
  available: boolean;
  countries: string[];
}

export interface AccountSummary {
  id: string;
  email: string;
  createdAt: number;
  profile?: AccountProfile;
  plan: PublicPlan;
  subscription: {
    planId: string;
    status: SubscriptionStatus;
    currentPeriodEnd: number | null;
    pastDueSince: number | null;
    provider: string;
  } | null;
  usage: {
    usedBytes: number;
    vaults: { id: string; createdAt: number; usedBytes: number; devices: number }[];
  };
  billing: { enabled: boolean; provider: string | null };
  mfa: MfaStatus;
}

export interface SessionInfo {
  label: string;
  createdAt: number;
  lastUsedAt: number;
  current: boolean;
}

export interface MfaChallenge {
  mfaRequired: true;
  ticket: string;
  expiresAt: number;
}

export interface MfaStatus {
  enabled: boolean;
  recoveryCodesLeft: number;
}

export interface PasskeySummary {
  id: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
}

export interface PasskeyChallenge<T> {
  challengeId: string;
  options: T;
}

export interface LoginResult {
  token: string;
  expiresAt: number;
  account: AccountSummary;
}

export interface CreatedVault {
  vaultId: string;
  deviceId: string;
  token: string;
}

export interface EntitlementGrant {
  token: string;
  expiresAt: number;
  plan: PublicPlan;
  limits: Limits;
}
