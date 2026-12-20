import {
  countryLookup,
  RegionService,
  type CountryLookup,
} from './services/account/region.service.ts';
import { ShareService } from './services/share/share.service.ts';
import { ShareController } from './controllers/share/share.controller.ts';
import type { AppConfig } from './config/env.ts';
import { AccountController } from './controllers/account/account.controller.ts';
import { AuthController } from './controllers/auth/auth.controller.ts';
import { BillingController } from './controllers/billing/billing.controller.ts';
import { DevController } from './controllers/dev/dev.controller.ts';
import { HealthController } from './controllers/health/health.controller.ts';
import { SyncController } from './controllers/sync/sync.controller.ts';
import { loadSigningKeys } from './core/crypto.ts';
import { clientIp } from './core/http.ts';
import { createLogger, type Logger } from './core/logger.ts';
import { Metrics } from './core/metrics.ts';
import { parsePlans, PlanCatalog } from './domain/plans.ts';
import { FakeBilling } from './infra/billing/fake/fake.provider.ts';
import type { BillingProvider } from './infra/billing/billing.provider.ts';
import { StripeBilling } from './infra/billing/stripe/stripe.provider.ts';
import type { BlobStore } from './infra/blob-store/blob-store.ts';
import { FsBlobStore } from './infra/blob-store/filesystem/filesystem.store.ts';
import { MemoryBlobStore } from './infra/blob-store/memory/memory.store.ts';
import { S3BlobStore } from './infra/blob-store/s3/s3.store.ts';
import { connect, type Db } from './infra/database/database.ts';
import { PgLiveBridge } from './infra/database/notifier.ts';
import { connectValkey } from './infra/valkey/client.ts';
import { ValkeyLiveBridge } from './infra/valkey/live-bridge.ts';
import { ValkeyRateCounter } from './infra/valkey/rate-counter.ts';
import { LiveGateway } from './gateway/live.gateway.ts';
import { LiveHub } from './services/live/live.hub.ts';
import { LogMailer } from './infra/mail/log/log.mailer.ts';
import type { Mailer } from './infra/mail/mailer.ts';
import { MemoryMailer } from './infra/mail/memory/memory.mailer.ts';
import { SmtpMailer } from './infra/mail/smtp/smtp.mailer.ts';
import { Guards } from './middleware/auth/auth.guard.ts';
import { UnitOfWork } from './repositories/index.ts';
import { AccountService } from './services/account/account.service.ts';
import { AuthService } from './services/auth/auth.service.ts';
import { ChallengeService } from './services/challenge/challenge.service.ts';
import { MfaService } from './services/mfa/mfa.service.ts';
import { PasskeyController } from './controllers/passkey/passkey.controller.ts';
import { PasskeyService, webauthnConfig } from './services/passkey/passkey.service.ts';
import { MfaController } from './controllers/mfa/mfa.controller.ts';
import { BillingService } from './services/billing/billing.service.ts';
import { MaintenanceService } from './services/maintenance/maintenance.service.ts';
import { MetricsService } from './services/metrics/metrics.service.ts';
import { PlanService } from './services/plan/plan.service.ts';
import { RateLimitService } from './services/rate-limit/rate-limit.service.ts';
import { SyncService } from './services/sync/sync.service.ts';
import { UploadService } from './services/sync/upload.service.ts';
import { VaultService } from './services/vault/vault.service.ts';

export interface Overrides {
  countryLookup?: CountryLookup;
  db?: Db;
  blobs?: BlobStore;
  uploadPartBytes?: number;
  mailer?: Mailer;
  billing?: BillingProvider | null;
  logger?: Logger;
  clock?: () => number;
}

function blobStore(config: AppConfig): BlobStore {
  if (config.blob.driver === 'memory') return new MemoryBlobStore();
  if (config.blob.driver === 'fs') return new FsBlobStore(config.blob.dir);
  return new S3BlobStore(config.blob.s3);
}

function mailer(config: AppConfig, logger: Logger): Mailer {
  if (config.mail.driver === 'memory') return new MemoryMailer();
  if (config.mail.driver === 'smtp') return new SmtpMailer(config.mail.smtpUrl, config.mail.from);
  return new LogMailer(logger);
}

function billing(config: AppConfig): BillingProvider | null {
  if (config.billing.driver === 'stripe')
    return new StripeBilling(config.billing.stripeSecretKey, config.billing.stripeWebhookSecret);
  if (config.billing.driver === 'fake') return new FakeBilling(config.apiBase, config.secret);
  return null;
}

function valkey(config: AppConfig, logger: Logger) {
  if (!config.valkeyUrl) return null;
  const scope = config.databaseSchema ?? 'public';
  return {
    counter: new ValkeyRateCounter(connectValkey(config.valkeyUrl, logger), `omnory:${scope}:`),
    bridge: new ValkeyLiveBridge(config.valkeyUrl, `omnory:${scope}:live`, logger),
  };
}

export function createContainer(config: AppConfig, overrides: Overrides = {}) {
  const logger = overrides.logger ?? createLogger(config.logLevel);
  const clock = overrides.clock ?? Date.now;
  const db = overrides.db ?? connect(config.databaseUrl, 10, config.databaseSchema);
  const blobs = overrides.blobs ?? blobStore(config);
  const mail = overrides.mailer ?? mailer(config, logger);
  const provider = overrides.billing !== undefined ? overrides.billing : billing(config);
  const metrics = new Metrics();
  const keys = loadSigningKeys(config.signingKey);
  const catalog = new PlanCatalog(
    parsePlans(config.plansJson, config.planEnv, provider?.id ?? null),
    config.plansEnabled,
  );

  const uow = new UnitOfWork(db);
  const cache = valkey(config, logger);
  const rateLimits = new RateLimitService(
    uow,
    config.rateLimitMultiplier,
    cache?.counter ?? null,
    () => metrics.inc('rate_limit_fallback_total'),
  );
  const plans = new PlanService(catalog, provider);
  const challenges = new ChallengeService(uow, config.secret, config.powBits);
  const regions = new RegionService(
    uow,
    overrides.countryLookup ?? countryLookup(config.geoDatabase),
  );
  const auth = new AuthService(uow, mail, rateLimits, config.secret, metrics, challenges, regions);
  const mfa = new MfaService(uow, auth, rateLimits, config.secret, config.previousSecret);
  const passkeys = new PasskeyService(
    uow,
    auth,
    rateLimits,
    webauthnConfig(config.publicUrl, config.webauthnRpId, config.webauthnOrigins),
  );
  const accounts = new AccountService(uow, plans, provider, metrics);
  const sharing = new ShareService(uow, plans, keys, regions, rateLimits);
  const vaults = new VaultService(uow, plans, keys, config.maxVaultsPerAccount, sharing);
  const billingService = new BillingService(
    uow,
    plans,
    provider,
    rateLimits,
    metrics,
    config.publicUrl,
    clock,
    config.allowedOrigins,
  );
  const hub = new LiveHub(
    cache?.bridge ??
      (overrides.db ? null : new PgLiveBridge(config.databaseUrl, db, config.databaseSchema)),
  );
  const sync = new SyncService(uow, blobs, keys, rateLimits, metrics, hub);
  const uploads = new UploadService(uow, blobs, metrics, overrides.uploadPartBytes);
  sharing.onAccessChange = (vaultId) => hub.revalidate(vaultId);
  const maintenance = new MaintenanceService(db, uow, blobs, logger, metrics);
  const metricsService = new MetricsService(uow, metrics);

  const services = {
    auth,
    accounts,
    vaults,
    billing: billingService,
    sync,
    plans,
    maintenance,
    rateLimits,
    regions,
    sharing,
  };
  const gateway = new LiveGateway({
    config,
    hub,
    sync,
    sharing,
    regions,
    rateLimits,
    logger,
    metrics,
    clock,
    clientIp: (req) => clientIp(req, config.trustProxy),
  });
  const controllers = {
    share: new ShareController(sharing, auth, regions),
    health: new HealthController(uow, plans, metricsService),
    auth: new AuthController(auth, accounts, challenges, mfa),
    mfa: new MfaController(mfa),
    passkey: new PasskeyController(passkeys, accounts),
    account: new AccountController(accounts, vaults, regions),
    billing: new BillingController(billingService),
    sync: new SyncController(sync, uploads),
    dev: new DevController(mail),
  };

  return {
    config,
    logger,
    clock,
    db,
    blobs,
    mailer: mail,
    billingProvider: provider,
    metrics,
    keys,
    services,
    live: { hub, gateway },
    async closeLive() {
      await hub.close();
      await cache?.counter.close();
    },
    controllers,
    guards: new Guards(auth, sync, regions, sharing),
  };
}

export type Container = ReturnType<typeof createContainer>;
export type Controllers = Container['controllers'];
