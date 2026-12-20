import { randomUUID } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import type { AppConfig } from '../config/env.ts';
import { AppError } from '../core/errors.ts';
import type { Logger } from '../core/logger.ts';
import type { Metrics } from '../core/metrics.ts';
import type { RateLimitService } from '../services/rate-limit/rate-limit.service.ts';
import type { RegionService } from '../services/account/region.service.ts';
import type { ShareService } from '../services/share/share.service.ts';
import type { SyncService } from '../services/sync/sync.service.ts';
import type { LiveHub } from '../services/live/live.hub.ts';

const PATH =
  /^(?:\/api)?\/v1\/vaults\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/live$/;
const TOKEN = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{20,64})$/;
const AUTH_TIMEOUT_MS = 8_000;
const HEARTBEAT_MS = 25_000;
const MAX_PER_DEVICE = 8;
const MAX_BACKLOG = 64 * 1024;
const MAX_RELAY_BACKLOG = 4 * 1024 * 1024;
const MAX_FRAME = 256 * 1024;
const RELAY_BURST = 300;
const RELAY_PER_SECOND = 120;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

type Channel = 'presence' | 'doc';

interface Auth {
  token: string;
  entitlement: string;
}

export interface LiveDeps {
  config: AppConfig;
  hub: LiveHub;
  sync: SyncService;
  sharing: ShareService;
  regions: RegionService;
  rateLimits: RateLimitService;
  logger: Logger;
  metrics: Metrics;
  clock: () => number;
  clientIp: (req: IncomingMessage) => string;
}

export class LiveGateway {
  private readonly wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_FRAME,
    perMessageDeflate: false,
  });
  private readonly devices = new Map<string, Set<WebSocket>>();

  constructor(private readonly deps: LiveDeps) {}

  get connections(): number {
    return this.wss.clients.size;
  }

  attach(server: Server): void {
    server.on('upgrade', (req, socket, head) => {
      void this.upgrade(req, socket, head).catch(() => socket.destroy());
    });
  }

  closeAll(): void {
    for (const client of this.wss.clients) client.close(1001, 'shutdown');
  }

  private reject(socket: Duplex, status: number, reason: string): void {
    socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    socket.destroy();
  }

  private originAllowed(req: IncomingMessage): boolean {
    const origin = req.headers.origin;
    if (!origin) return true;
    if (this.deps.config.allowedOrigins.includes(origin)) return true;
    try {
      return new URL(origin).host === req.headers.host;
    } catch {
      return false;
    }
  }

  private async upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    const vaultId = PATH.exec(new URL(req.url ?? '/', 'http://localhost').pathname)?.[1];
    if (!vaultId) return this.reject(socket, 404, 'Not Found');
    if (!this.originAllowed(req)) return this.reject(socket, 403, 'Forbidden');
    const ip = this.deps.clientIp(req);
    try {
      await this.deps.rateLimits.throttle(`live:${ip}`, 120, 60_000, this.deps.clock());
    } catch {
      return this.reject(socket, 429, 'Too Many Requests');
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => this.accept(ws, vaultId, ip));
  }

  private async verify(vaultId: string, auth: Auth, ip: string): Promise<string> {
    const { sync, sharing, regions, clock } = this.deps;
    const now = clock();
    const match = TOKEN.exec(auth.token);
    const entitlement = await sync.verifyEntitlement(auth.entitlement, vaultId, now);
    const deviceId = await sync.authenticateDevice(
      match ? { id: match[1]!, secret: match[2]! } : null,
      vaultId,
      now,
    );
    await sharing.authorizeDevice(
      deviceId,
      entitlement,
      'GET',
      `/v1/vaults/${vaultId}/ops`,
      ip,
      now,
    );
    await regions.assertVault(vaultId, ip);
    return deviceId;
  }

  private accept(ws: WebSocket, vaultId: string, ip: string): void {
    const { hub, metrics } = this.deps;
    let auth: Auth | null = null;
    let deviceId = '';
    let unsubscribe: (() => void) | null = null;
    let alive = true;
    let authenticating = false;

    const peerId = randomUUID();
    let role = 'viewer';
    let tokens = RELAY_BURST;
    let refilledAt = Date.now();

    const send = (message: object, backlog = MAX_BACKLOG) => {
      if (ws.readyState === ws.OPEN && ws.bufferedAmount < backlog)
        ws.send(JSON.stringify(message));
    };
    const allowed = () => {
      const now = Date.now();
      tokens = Math.min(RELAY_BURST, tokens + ((now - refilledAt) / 1000) * RELAY_PER_SECOND);
      refilledAt = now;
      if (tokens < 1) return false;
      tokens -= 1;
      return true;
    };
    const relay = (data: RawData) => {
      const frame = parseRelay(data);
      if (!frame || !allowed()) return;
      if (frame.channel === 'doc' && role === 'viewer') return;
      metrics.inc('live_relayed_total', { channel: frame.channel });
      hub.peer(vaultId, { type: 'relay', from: peerId, channel: frame.channel, ct: frame.ct });
    };
    const fail = (error: unknown) => {
      const known = error instanceof AppError;
      const code = known ? Math.min(4000 + error.status, 4999) : 4500;
      ws.close(code, known ? error.code.slice(0, 100) : 'internal_error');
    };

    const authTimer = setTimeout(() => ws.close(4408, 'auth_timeout'), AUTH_TIMEOUT_MS);
    const heartbeat = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
      send({ type: 'hb' });
    }, HEARTBEAT_MS);
    const recheck = () => {
      if (auth)
        void this.verify(vaultId, auth, ip).catch((error: unknown) => {
          if (error instanceof AppError && error.status >= 500) return;
          fail(error);
        });
    };
    const revalidate = setInterval(recheck, this.deps.config.liveRevalidateMs);

    ws.on('pong', () => {
      alive = true;
    });
    ws.on('message', (data: RawData, binary: boolean) => {
      alive = true;
      if (auth) {
        if (!binary && unsubscribe) relay(data);
        return;
      }
      if (authenticating) return;
      if (!binary && data.toString().length > 16 * 1024) return ws.close(4400, 'invalid_auth');
      authenticating = true;
      void (async () => {
        const parsed = binary ? null : parseAuth(data);
        if (!parsed) return ws.close(4400, 'invalid_auth');
        deviceId = await this.verify(vaultId, parsed, ip);
        const identity = await this.deps.sharing.presence(deviceId, vaultId);
        if (ws.readyState !== ws.OPEN) return;
        role = identity.role;
        const join = { type: 'join' as const, from: peerId, ...identity };
        auth = parsed;
        clearTimeout(authTimer);
        const peers = this.devices.get(deviceId) ?? new Set<WebSocket>();
        peers.add(ws);
        this.devices.set(deviceId, peers);
        if (peers.size > MAX_PER_DEVICE) peers.values().next().value?.close(4409, 'too_many');
        unsubscribe = hub.subscribe(vaultId, (event) => {
          if (event.kind === 'ops') {
            if (event.origin !== deviceId) send({ type: 'ops', cursor: event.cursor });
          } else if (event.kind === 'revalidate') recheck();
          else if (event.kind === 'who') {
            if (event.from !== peerId) hub.peer(vaultId, join, event.from);
          } else if (event.message.from !== peerId && (!event.to || event.to === peerId)) {
            const durable = event.message.type !== 'relay' || event.message['channel'] === 'doc';
            send(event.message, durable ? MAX_RELAY_BACKLOG : MAX_BACKLOG);
          }
        });
        metrics.inc('live_connections_total');
        send({ type: 'ready', self: peerId });
        hub.peer(vaultId, join);
        hub.who(vaultId, peerId);
      })().catch(fail);
    });
    ws.on('close', () => {
      clearTimeout(authTimer);
      clearInterval(heartbeat);
      clearInterval(revalidate);
      if (unsubscribe) {
        unsubscribe();
        hub.peer(vaultId, { type: 'leave', from: peerId });
      }
      const peers = this.devices.get(deviceId);
      peers?.delete(ws);
      if (peers?.size === 0) this.devices.delete(deviceId);
    });
    ws.on('error', () => ws.terminate());
  }
}

function parseRelay(data: RawData): { channel: Channel; ct: string } | null {
  try {
    const value = JSON.parse(data.toString()) as Record<string, unknown>;
    const { type, channel, ct } = value;
    return type === 'relay' &&
      (channel === 'presence' || channel === 'doc') &&
      typeof ct === 'string' &&
      BASE64.test(ct)
      ? { channel, ct }
      : null;
  } catch {
    return null;
  }
}

function parseAuth(data: RawData): Auth | null {
  try {
    const value = JSON.parse(data.toString()) as Record<string, unknown>;
    return value['type'] === 'auth' &&
      typeof value['token'] === 'string' &&
      typeof value['entitlement'] === 'string'
      ? { token: value['token'], entitlement: value['entitlement'] }
      : null;
  } catch {
    return null;
  }
}
