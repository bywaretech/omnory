import type { Redis } from 'iovalkey';
import type { Logger } from '../../core/logger.ts';
import type { LiveBridge } from '../../services/live/live.hub.ts';
import { Breaker } from './breaker.ts';
import { connectValkey } from './client.ts';

export class ValkeyLiveBridge implements LiveBridge {
  readonly maxBytes = 512 * 1024;
  private readonly publisher: Redis;
  private readonly subscriber: Redis;
  private handler: (payload: string) => void = () => undefined;
  private listening = false;
  private readonly breaker = new Breaker();

  constructor(
    url: string,
    private readonly channel: string,
    logger: Logger,
  ) {
    this.publisher = connectValkey(url, logger);
    this.subscriber = connectValkey(url, logger, {
      autoResubscribe: false,
      maxRetriesPerRequest: null,
    });
    this.subscriber.on('ready', () => {
      this.subscriber.subscribe(this.channel).then(
        () => (this.listening = true),
        () => this.subscriber.disconnect(true),
      );
    });
    this.subscriber.on('close', () => (this.listening = false));
    this.subscriber.on('message', (channel: string, payload: string) => {
      if (channel === this.channel) this.handler(payload);
    });
  }

  onMessage(handler: (payload: string) => void): void {
    this.handler = handler;
  }

  async publish(payload: string): Promise<void> {
    if (!this.listening) throw new Error('live bridge offline');
    await this.breaker.run(() => this.publisher.publish(this.channel, payload));
  }

  async close(): Promise<void> {
    this.listening = false;
    this.publisher.disconnect();
    this.subscriber.disconnect();
  }
}
