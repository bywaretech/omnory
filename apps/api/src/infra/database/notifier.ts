import pg from 'pg';
import type { Db } from './database.ts';
import type { LiveBridge } from '../../services/live/live.hub.ts';

const RECONNECT_MS = 2_000;

export class PgLiveBridge implements LiveBridge {
  readonly maxBytes = 7_500;
  private readonly channel: string;
  private handler: (payload: string) => void = () => undefined;
  private client: pg.Client | null = null;
  private timer: NodeJS.Timeout | null = null;
  private closed = false;

  constructor(
    private readonly url: string,
    private readonly db: Db,
    schema?: string,
  ) {
    this.channel = schema ? `omnory_live_${schema}` : 'omnory_live';
    if (!/^[a-z_][a-z0-9_]{0,62}$/.test(this.channel)) throw new Error('invalid channel');
    void this.connect();
  }

  onMessage(handler: (payload: string) => void): void {
    this.handler = handler;
  }

  async publish(payload: string): Promise<void> {
    if (!this.client) throw new Error('live bridge offline');
    await this.db.query('SELECT pg_notify($1, $2)', [this.channel, payload]);
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    const client = this.client;
    this.client = null;
    await client?.end().catch(() => undefined);
  }

  private async connect(): Promise<void> {
    if (this.closed) return;
    const client = new pg.Client({ connectionString: this.url });
    const lost = () => {
      if (this.client === client) this.client = null;
      client.removeAllListeners();
      client.on('error', () => undefined);
      void client.end().catch(() => undefined);
      if (!this.closed && !this.timer)
        this.timer = setTimeout(() => {
          this.timer = null;
          void this.connect();
        }, RECONNECT_MS).unref();
    };
    client.on('error', lost);
    client.on('end', lost);
    client.on('notification', (message) => {
      if (message.channel === this.channel && message.payload) this.handler(message.payload);
    });
    try {
      await client.connect();
      await client.query(`LISTEN ${this.channel}`);
      if (this.closed) return void (await client.end());
      this.client = client;
    } catch {
      lost();
    }
  }
}
