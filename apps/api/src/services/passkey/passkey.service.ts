import {
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { badRequest, conflict, notFound, unauthorized, unavailable } from '../../core/errors.ts';
import type { AccountSession } from '../../domain/types.ts';
import type { UnitOfWork } from '../../repositories/index.ts';
import type { AuthService } from '../auth/auth.service.ts';
import type { RateLimitService } from '../rate-limit/rate-limit.service.ts';

const CHALLENGE_TTL = 5 * 60_000;
const MAX_PASSKEYS = 20;
const TRANSPORTS = new Set(['ble', 'cable', 'hybrid', 'internal', 'nfc', 'smart-card', 'usb']);

export interface WebauthnConfig {
  rpId: string | null;
  origins: string[];
  rpName: string;
}

export function webauthnConfig(
  publicUrl: string,
  rpId: string | undefined,
  origins: string | undefined,
): WebauthnConfig {
  const url = new URL(publicUrl);
  const host = rpId?.trim() || url.hostname;
  return {
    rpId: isIP(host) ? null : host,
    origins: origins
      ? origins
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean)
      : [url.origin],
    rpName: 'Omnory',
  };
}

const transportsOf = (values: readonly string[] | undefined): AuthenticatorTransportFuture[] =>
  (values ?? []).filter((t) => TRANSPORTS.has(t)) as AuthenticatorTransportFuture[];

const nameOf = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, 60) : 'Passkey';

export class PasskeyService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly auth: AuthService,
    private readonly rateLimits: RateLimitService,
    private readonly config: WebauthnConfig,
  ) {}

  private rpId(): string {
    if (!this.config.rpId) throw unavailable('passkeys_unavailable');
    return this.config.rpId;
  }

  async registrationOptions(session: AccountSession, now: number) {
    const rpID = this.rpId();
    await this.rateLimits.consume(`passkey-reg:${session.accountId}`, 20, 60 * 60_000, now);
    const existing = await this.uow.repos.passkeys.list(session.accountId);
    if (existing.length >= MAX_PASSKEYS) throw conflict('passkey_limit');
    const options = await generateRegistrationOptions({
      rpName: this.config.rpName,
      rpID,
      userName: session.email,
      userID: Buffer.from(session.accountId.replace(/-/g, ''), 'hex'),
      attestationType: 'none',
      excludeCredentials: existing.map((p) => ({
        id: p.id,
        transports: transportsOf(p.transports),
      })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    const challengeId = randomUUID();
    await this.uow.repos.passkeys.createChallenge(
      challengeId,
      options.challenge,
      'register',
      session.accountId,
      now + CHALLENGE_TTL,
    );
    return { challengeId, options };
  }

  async register(
    session: AccountSession,
    challengeId: string,
    response: unknown,
    name: unknown,
    now: number,
  ) {
    const rpID = this.rpId();
    return this.uow.transaction(async (r) => {
      const challenge = await r.passkeys.takeChallenge(challengeId, 'register', now);
      if (!challenge || challenge.account_id !== session.accountId)
        throw badRequest('passkey_challenge');
      let verification;
      try {
        verification = await verifyRegistrationResponse({
          response: response as RegistrationResponseJSON,
          expectedChallenge: challenge.challenge,
          expectedOrigin: this.config.origins,
          expectedRPID: rpID,
          requireUserVerification: true,
        });
      } catch {
        throw badRequest('passkey_invalid');
      }
      if (!verification.verified || !verification.registrationInfo)
        throw badRequest('passkey_invalid');
      const credential = verification.registrationInfo.credential;
      if (await r.passkeys.find(credential.id)) throw conflict('passkey_exists');
      if ((await r.passkeys.count(session.accountId)) >= MAX_PASSKEYS)
        throw conflict('passkey_limit');
      await r.passkeys.create({
        id: credential.id,
        account_id: session.accountId,
        public_key: Buffer.from(credential.publicKey),
        counter: credential.counter,
        transports: transportsOf(credential.transports),
        name: nameOf(name),
        created_at: now,
      });
      return { id: credential.id, name: nameOf(name), createdAt: now, lastUsedAt: null };
    });
  }

  async loginOptions(ip: string, now: number) {
    const rpID = this.rpId();
    await this.rateLimits.consume(`passkey-login-ip:${ip}`, 30, 60_000, now);
    const options = await generateAuthenticationOptions({ rpID, userVerification: 'required' });
    const challengeId = randomUUID();
    await this.uow.repos.passkeys.createChallenge(
      challengeId,
      options.challenge,
      'login',
      null,
      now + CHALLENGE_TTL,
    );
    return { challengeId, options };
  }

  async login(challengeId: string, response: unknown, label: string, ip: string, now: number) {
    const rpID = this.rpId();
    await this.rateLimits.consume(`passkey-verify-ip:${ip}`, 30, 60_000, now);
    const id =
      response &&
      typeof response === 'object' &&
      typeof (response as { id?: unknown }).id === 'string'
        ? (response as { id: string }).id
        : '';
    return this.uow.transaction(async (r) => {
      const challenge = await r.passkeys.takeChallenge(challengeId, 'login', now);
      if (!challenge) throw badRequest('passkey_challenge');
      const passkey = id ? await r.passkeys.findForUpdate(id) : null;
      if (!passkey) throw unauthorized();
      let verification;
      try {
        verification = await verifyAuthenticationResponse({
          response: response as AuthenticationResponseJSON,
          expectedChallenge: challenge.challenge,
          expectedOrigin: this.config.origins,
          expectedRPID: rpID,
          requireUserVerification: true,
          credential: {
            id: passkey.id,
            publicKey: new Uint8Array(passkey.public_key),
            counter: passkey.counter,
            transports: transportsOf(passkey.transports),
          },
        });
      } catch {
        throw unauthorized();
      }
      if (!verification.verified) throw unauthorized();
      await r.passkeys.recordUse(passkey.id, verification.authenticationInfo.newCounter, now);
      return this.auth.createSession(r, passkey.account_id, label, now, ip);
    });
  }

  async list(session: AccountSession) {
    return (await this.uow.repos.passkeys.list(session.accountId)).map((p) => ({
      id: p.id,
      name: p.name,
      createdAt: p.created_at,
      lastUsedAt: p.last_used_at,
    }));
  }

  async rename(session: AccountSession, id: string, name: unknown): Promise<void> {
    if (!(await this.uow.repos.passkeys.rename(session.accountId, id, nameOf(name))))
      throw notFound();
  }

  async remove(session: AccountSession, id: string): Promise<void> {
    if (!(await this.uow.repos.passkeys.delete(session.accountId, id))) throw notFound();
  }
}
