import { Redis, type RedisOptions } from 'iovalkey';
import type { Logger } from '../../core/logger.ts';

export function connectValkey(url: string, logger: Logger, options: RedisOptions = {}): Redis {
  const client = new Redis(url, {
    // Fail fast so callers can fall back instead of queueing behind an outage.
    enableOfflineQueue: false,
    autoResendUnfulfilledCommands: false,
    maxRetriesPerRequest: 0,
    commandTimeout: 250,
    connectTimeout: 2_000,
    retryStrategy: (attempt) => Math.min(attempt * 200, 2_000),
    ...options,
  });
  let failing = false;
  client.on('error', (error: Error) => {
    if (!failing) logger.log('warn', 'valkey unavailable', { error: error.name });
    failing = true;
  });
  client.on('ready', () => {
    if (failing) logger.log('info', 'valkey reconnected');
    failing = false;
  });
  return client;
}
