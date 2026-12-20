import { createApp } from './app.ts';
import { loadConfig } from './config/env.ts';
import { createContainer } from './container.ts';
import { S3BlobStore } from './infra/blob-store/s3/s3.store.ts';
import { migrate, prepareSchema } from './infra/database/database.ts';

const config = loadConfig();
if (config.databaseSchema)
  await prepareSchema(config.databaseUrl, config.databaseSchema, config.resetDatabase);
const container = createContainer(config);
const { logger, db, services, blobs } = container;

const applied = await migrate(db);
if (applied.length) logger.log('info', 'migrations applied', { applied });
if (blobs instanceof S3BlobStore) await blobs.ensureBucket();
if (!config.signingKey)
  logger.log('warn', 'OMNORY_SIGNING_KEY not set: using an ephemeral key (development only)');

const server = createApp(container);
server.requestTimeout = 5 * 60_000;
server.headersTimeout = 30_000;
server.listen(config.port, config.host, () =>
  logger.log('info', 'api listening', {
    host: config.host,
    port: config.port,
    plans: config.plansEnabled,
    billing: config.billing.driver,
    blobs: config.blob.driver,
    valkey: Boolean(config.valkeyUrl),
  }),
);

const sweep = setInterval(() => {
  services.maintenance.sweep(container.clock()).catch((error: Error) => {
    container.metrics.inc('maintenance_failures_total');
    logger.log('error', 'maintenance failed', { error: error.name });
  });
}, config.sweepIntervalMs);
sweep.unref();

let stopping = false;
const shutdown = (signal: string) => {
  if (stopping) return;
  stopping = true;
  logger.log('info', 'shutting down', { signal });
  clearInterval(sweep);
  container.live.gateway.closeAll();
  void container.closeLive();
  server.close(() => void db.close().finally(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
