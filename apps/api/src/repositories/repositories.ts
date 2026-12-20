import { ShareRepository } from './share/share.repository.ts';
import type { Queryable } from '../infra/database/database.ts';
import { AccountRepository } from './account/account.repository.ts';
import { BillingEventRepository } from './billing-event/billing-event.repository.ts';
import { BlobRepository } from './blob/blob.repository.ts';
import { UploadRepository } from './blob/upload.repository.ts';
import { ChallengeRepository } from './challenge/challenge.repository.ts';
import { DeviceRepository } from './device/device.repository.ts';
import { InviteRepository } from './invite/invite.repository.ts';
import { LoginCodeRepository } from './login-code/login-code.repository.ts';
import { MfaRepository } from './mfa/mfa.repository.ts';
import { OpRepository } from './op/op.repository.ts';
import { PasskeyRepository } from './passkey/passkey.repository.ts';
import { RateLimitRepository } from './rate-limit/rate-limit.repository.ts';
import { RecoveryCodeRepository } from './recovery-code/recovery-code.repository.ts';
import { SessionRepository } from './session/session.repository.ts';
import { SubscriptionRepository } from './subscription/subscription.repository.ts';
import { VaultOwnerRepository } from './vault-owner/vault-owner.repository.ts';
import { VaultRepository } from './vault/vault.repository.ts';

export function repositories(q: Queryable) {
  return {
    shares: new ShareRepository(q),
    accounts: new AccountRepository(q),
    loginCodes: new LoginCodeRepository(q),
    sessions: new SessionRepository(q),
    subscriptions: new SubscriptionRepository(q),
    billingEvents: new BillingEventRepository(q),
    vaultOwners: new VaultOwnerRepository(q),
    vaults: new VaultRepository(q),
    devices: new DeviceRepository(q),
    invites: new InviteRepository(q),
    ops: new OpRepository(q),
    blobs: new BlobRepository(q),
    uploads: new UploadRepository(q),
    rateLimits: new RateLimitRepository(q),
    challenges: new ChallengeRepository(q),
    mfa: new MfaRepository(q),
    recoveryCodes: new RecoveryCodeRepository(q),
    passkeys: new PasskeyRepository(q),
  };
}

export type Repositories = ReturnType<typeof repositories>;
