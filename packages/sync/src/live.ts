export interface LiveSocket {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

export interface LiveChannelOptions {
  url: string;
  credentials(force: boolean): Promise<{ token: string; entitlement: string }>;
  onChange(): void;
  onMessage?(message: Record<string, unknown>): void;
  onStatus?(connected: boolean): void;
  open?(url: string): LiveSocket;
  random?(): number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  silenceMs?: number;
}

const OPEN = 1;
const AUTH_FAILURE_CODES = new Set([4400, 4401, 4403]);

export class LiveChannel {
  private socket: LiveSocket | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private watchdog: ReturnType<typeof setTimeout> | null = null;
  private attempts = 0;
  private refreshCredentials = false;
  private running = false;
  private ready = false;

  constructor(private readonly options: LiveChannelOptions) {}

  get connected(): boolean {
    return this.ready;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.connect();
  }

  stop(): void {
    this.running = false;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.clearWatchdog();
    const socket = this.socket;
    this.socket = null;
    this.setReady(false);
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      socket.close(1000, 'stop');
    }
  }

  wake(): void {
    if (!this.running || this.socket || this.retry === null) return;
    clearTimeout(this.retry);
    this.retry = null;
    this.connect();
  }

  send(message: object): boolean {
    const socket = this.socket;
    if (!this.ready || !socket || socket.readyState !== OPEN) return false;
    socket.send(JSON.stringify(message));
    return true;
  }

  private setReady(value: boolean): void {
    if (this.ready === value) return;
    this.ready = value;
    this.options.onStatus?.(value);
  }

  private connect(): void {
    if (!this.running || this.socket) return;
    let socket: LiveSocket;
    try {
      socket = (this.options.open ?? ((url) => new WebSocket(url) as unknown as LiveSocket))(
        this.options.url,
      );
    } catch {
      return this.scheduleRetry();
    }
    this.socket = socket;
    socket.onopen = () => {
      void this.options
        .credentials(this.refreshCredentials)
        .then((credentials) => {
          if (this.socket !== socket || socket.readyState !== OPEN) return;
          this.refreshCredentials = false;
          socket.send(JSON.stringify({ type: 'auth', ...credentials }));
        })
        .catch(() => socket.close(4000, 'credentials'));
    };
    socket.onmessage = (event) => {
      this.armWatchdog();
      if (typeof event.data !== 'string') return;
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(event.data) as Record<string, unknown>;
      } catch {
        return;
      }
      if (typeof message !== 'object' || message === null) return;
      if (message['type'] === 'ready') {
        this.attempts = 0;
        this.setReady(true);
        this.options.onMessage?.(message);
        this.options.onChange();
      } else if (message['type'] === 'ops') this.options.onChange();
      else this.options.onMessage?.(message);
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.clearWatchdog();
      this.setReady(false);
      if (AUTH_FAILURE_CODES.has(event.code)) this.refreshCredentials = true;
      this.scheduleRetry(AUTH_FAILURE_CODES.has(event.code));
    };
    socket.onerror = () => undefined;
    this.armWatchdog();
  }

  private armWatchdog(): void {
    this.clearWatchdog();
    this.watchdog = setTimeout(
      () => this.socket?.close(4000, 'silent'),
      this.options.silenceMs ?? 70_000,
    );
  }

  private clearWatchdog(): void {
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = null;
  }

  private scheduleRetry(authFailure = false): void {
    if (!this.running || this.retry) return;
    const base = this.options.baseDelayMs ?? 1_000;
    const max = this.options.maxDelayMs ?? 30_000;
    const exponential = Math.min(max, base * 2 ** Math.min(this.attempts, 10));
    const floor = authFailure ? Math.min(max, 5_000) : 0;
    const jitter = 0.5 + (this.options.random ?? Math.random)() * 0.5;
    this.attempts += 1;
    this.retry = setTimeout(
      () => {
        this.retry = null;
        this.connect();
      },
      Math.max(floor, exponential * jitter),
    );
  }
}

export function liveUrl(serverUrl: string, vaultId: string): string {
  const url = new URL(`${serverUrl.replace(/\/$/, '')}/v1/vaults/${vaultId}/live`);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}
