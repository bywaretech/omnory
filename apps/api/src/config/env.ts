import type { Level } from '../core/logger.ts';

export type BlobDriver = 's3' | 'fs' | 'memory';
export type MailDriver = 'smtp' | 'log' | 'memory';
export type BillingDriver = 'stripe' | 'fake' | 'none';

export type Env = Record<string, string | undefined>;

export interface AppConfig {
  production: boolean;
  host: string;
  port: number;
  databaseUrl: string;
  databaseSchema: string | undefined;
  valkeyUrl: string | null;
  resetDatabase: boolean;
  rateLimitMultiplier: number;
  publicUrl: string;
  apiBase: string;
  allowedOrigins: string[];
  webauthnRpId: string | undefined;
  webauthnOrigins: string | undefined;
  trustProxy: boolean;
  geoDatabase: string | undefined;
  secret: Buffer;
  previousSecret: Buffer | null;
  signingKey: string | undefined;
  plansEnabled: boolean;
  plansJson: string | undefined;
  planEnv: Env;
  maxVaultsPerAccount: number;
  powBits: number;
  devRoutes: boolean;
  metricsToken: string | null;
  logLevel: Level;
  sweepIntervalMs: number;
  liveRevalidateMs: number;
  blob: {
    driver: BlobDriver;
    dir: string;
    s3: { endpoint: string; region: string; bucket: string; accessKey: string; secretKey: string };
  };
  mail: { driver: MailDriver; smtpUrl: string; from: string };
  billing: { driver: BillingDriver; stripeSecretKey: string; stripeWebhookSecret: string };
}

function required(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function oneOf<T extends string>(env: Env, name: string, values: readonly T[], fallback: T): T {
  const value = (env[name] ?? fallback) as T;
  if (!values.includes(value)) throw new Error(`${name} must be one of ${values.join(', ')}`);
  return value;
}

function secretFrom(env: Env, production: boolean): Buffer {
  const raw = env['OMNORY_SECRET'];
  if (!raw) {
    if (production)
      throw new Error('OMNORY_SECRET is required in production (32+ random bytes, base64)');
    return Buffer.from('omnory-development-secret-not-for-production-use');
  }
  const decoded = Buffer.from(raw, 'base64');
  if (decoded.length < 32) throw new Error('OMNORY_SECRET must decode to at least 32 bytes');
  return decoded;
}

function valkeyUrl(env: Env): string | null {
  const value = env['OMNORY_VALKEY_URL'];
  if (!value) return null;
  if (!/^rediss?:\/\//.test(value) || !URL.canParse(value))
    throw new Error('OMNORY_VALKEY_URL must be a redis:// or rediss:// URL');
  return value;
}

export function loadConfig(env: Env = process.env): AppConfig {
  const production = env['NODE_ENV'] === 'production';
  const publicUrl = (env['OMNORY_PUBLIC_URL'] ?? 'http://127.0.0.1:5173').replace(/\/$/, '');
  const devRoutes = env['OMNORY_DEV_ROUTES'] === '1';
  if (production && devRoutes) throw new Error('OMNORY_DEV_ROUTES cannot be enabled in production');
  if (production && !publicUrl.startsWith('https://'))
    throw new Error('OMNORY_PUBLIC_URL must be https in production');
  const blobDriver = oneOf(
    env,
    'OMNORY_BLOB_STORE',
    ['s3', 'fs', 'memory'] as const,
    production ? 's3' : 'fs',
  );
  const mailDriver = oneOf(
    env,
    'OMNORY_MAIL',
    ['smtp', 'log', 'memory'] as const,
    production ? 'smtp' : 'log',
  );
  const billingDriver = oneOf(env, 'OMNORY_BILLING', ['stripe', 'fake', 'none'] as const, 'none');
  if (
    production &&
    (blobDriver === 'memory' || mailDriver === 'memory' || billingDriver === 'fake')
  )
    throw new Error('memory/fake drivers are for development and tests only');
  const signingKey = env['OMNORY_SIGNING_KEY'];
  if (production && !signingKey)
    throw new Error('OMNORY_SIGNING_KEY (Ed25519 PKCS#8 PEM) is required in production');
  const resetDatabase = env['OMNORY_DATABASE_RESET'] === '1';
  const rateLimitMultiplier = Number(env['OMNORY_RATE_LIMIT_MULTIPLIER'] ?? 1);
  if (production && (resetDatabase || rateLimitMultiplier !== 1))
    throw new Error(
      'OMNORY_DATABASE_RESET and OMNORY_RATE_LIMIT_MULTIPLIER are for development only',
    );
  const level = oneOf(env, 'OMNORY_LOG_LEVEL', ['debug', 'info', 'warn', 'error'] as const, 'info');
  return {
    production,
    host: env['HOST'] ?? '127.0.0.1',
    port: Number(env['PORT'] ?? 8787),
    databaseUrl: required(env, 'OMNORY_DATABASE_URL'),
    databaseSchema: env['OMNORY_DATABASE_SCHEMA'],
    valkeyUrl: valkeyUrl(env),
    resetDatabase,
    rateLimitMultiplier,
    publicUrl,
    apiBase: (env['OMNORY_API_BASE'] ?? `${publicUrl}/api`).replace(/\/$/, ''),
    allowedOrigins: (env['OMNORY_ALLOWED_ORIGINS'] ?? '').split(',').filter(Boolean),
    webauthnRpId: env['OMNORY_WEBAUTHN_RP_ID'],
    webauthnOrigins: env['OMNORY_WEBAUTHN_ORIGINS'],
    trustProxy: env['OMNORY_TRUST_PROXY'] === '1',
    geoDatabase: env['OMNORY_GEO_DATABASE'],
    secret: secretFrom(env, production),
    previousSecret: env['OMNORY_SECRET_PREVIOUS']
      ? Buffer.from(env['OMNORY_SECRET_PREVIOUS'], 'base64')
      : null,
    signingKey,
    plansEnabled: env['OMNORY_PLANS'] !== 'off',
    plansJson: env['OMNORY_PLANS_JSON'],
    planEnv: Object.fromEntries(
      Object.entries(env).filter(
        ([k]) => k.startsWith('STRIPE_PRICE_') || /^OMNORY_PLAN_.+_LABEL$/.test(k),
      ),
    ),
    maxVaultsPerAccount: Number(env['OMNORY_MAX_VAULTS_PER_ACCOUNT'] ?? 3),
    powBits: Math.min(24, Math.max(0, Number(env['OMNORY_POW_BITS'] ?? 16))),
    devRoutes,
    metricsToken: env['OMNORY_METRICS_TOKEN'] ?? null,
    logLevel: level,
    sweepIntervalMs: Number(env['OMNORY_SWEEP_INTERVAL_MS'] ?? 60_000),
    liveRevalidateMs: Math.max(250, Number(env['OMNORY_LIVE_REVALIDATE_MS'] ?? 45_000)),
    blob: {
      driver: blobDriver,
      dir: env['OMNORY_BLOB_DIR'] ?? '.omnory-blobs',
      s3: {
        endpoint: env['OMNORY_S3_ENDPOINT'] ?? '',
        region: env['OMNORY_S3_REGION'] ?? 'us-east-1',
        bucket: env['OMNORY_S3_BUCKET'] ?? 'omnory',
        accessKey: env['OMNORY_S3_ACCESS_KEY'] ?? '',
        secretKey: env['OMNORY_S3_SECRET_KEY'] ?? '',
      },
    },
    mail: {
      driver: mailDriver,
      smtpUrl: env['OMNORY_SMTP_URL'] ?? '',
      from: env['OMNORY_MAIL_FROM'] ?? 'Omnory <no-reply@localhost>',
    },
    billing: {
      driver: billingDriver,
      stripeSecretKey: env['STRIPE_SECRET_KEY'] ?? '',
      stripeWebhookSecret: env['STRIPE_WEBHOOK_SECRET'] ?? '',
    },
  };
}
