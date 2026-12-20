import { DomainError } from '@omnory/domain';
import {
  AccountApi,
  type AccountSummary,
  type AccountProfile,
  type RegionPolicy,
  ApiError,
  type LoginResult,
  type PlansResponse,
} from '@omnory/api-client';
import type { AppServices } from '../../app/services';
import { useUi } from '../../state/ui';
import { apiBaseUrl, configuredApiUrl } from './api-base';

const SESSION_META = 'accountSession';
const ENTITLEMENT_MARGIN = 60_000;

interface StoredSession {
  token: string;
  email: string;
  expiresAt: number;
}

export type AccountState =
  | { phase: 'signed-out' }
  | { phase: 'loading'; email: string }
  | { phase: 'signed-in'; email: string; account: AccountSummary }
  | { phase: 'offline'; email: string; account: AccountSummary | null };

const WELCOMED_KEY = 'omnory.plans.welcomed.v1';

function showWelcomeOnce(accountId: string) {
  if (navigator.webdriver) return;
  try {
    const seen = new Set((localStorage.getItem(WELCOMED_KEY) ?? '').split(',').filter(Boolean));
    const key = accountId.slice(-12);
    if (seen.has(key)) return;
    seen.add(key);
    localStorage.setItem(WELCOMED_KEY, [...seen].slice(-20).join(','));
  } catch {
    return;
  }
  useUi.getState().openDialog({ type: 'plans', intro: 'welcome' });
}

function isSafeRedirect(url: string): boolean {
  try {
    const parsed = new URL(url, location.href);
    return parsed.protocol === 'https:' || parsed.origin === location.origin;
  } catch {
    return false;
  }
}

export class AccountManager {
  readonly api = new AccountApi(apiBaseUrl());
  private session: StoredSession | null = null;
  private mfaTicket: string | null = null;
  private state: AccountState = { phase: 'signed-out' };
  private readonly listeners = new Set<() => void>();
  private readonly entitlements = new Map<string, { token: string; expiresAt: number }>();

  constructor(private readonly services: AppServices) {}

  get available(): boolean {
    if (this.services.mode.temporary) return false;
    return this.services.platform.capabilities.kind === 'web' || configuredApiUrl() !== null;
  }

  get external(): boolean {
    return this.services.platform.capabilities.kind !== 'web';
  }

  get signedIn(): boolean {
    return !this.services.isClosed && this.session !== null;
  }

  getState = (): AccountState => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private readonly onFocus = () => {
    if (this.session) void this.refresh().then(() => this.services.sync.retryIfBlocked());
  };

  dispose(): void {
    window.removeEventListener('focus', this.onFocus);
  }

  private set(state: AccountState): void {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  sessionToken(): string {
    if (!this.session || this.services.isClosed) throw new ApiError(401, 'unauthorized');
    return this.session.token;
  }

  async restore(): Promise<void> {
    if (!this.available) return;
    const stored = await this.services.repository.getMeta<StoredSession>(SESSION_META);
    if (!stored || typeof stored.token !== 'string' || stored.expiresAt <= Date.now()) return;
    this.session = stored;
    this.set({ phase: 'loading', email: stored.email });
    if (this.external) window.addEventListener('focus', this.onFocus);
    await this.refresh();
  }

  async refresh(): Promise<AccountSummary | null> {
    if (!this.session || this.services.isClosed) return null;
    const session = this.session;
    try {
      const token = session.token;
      const account = await this.api.me(token);
      if (this.services.isClosed || this.session !== session) return null;
      this.set({ phase: 'signed-in', email: account.email, account });
      return account;
    } catch (error) {
      if (this.services.isClosed || this.session !== session) return null;
      if (
        error instanceof ApiError &&
        (error.status === 401 || error.code === 'login_region_blocked')
      ) {
        await this.clear();
        return null;
      }
      this.set({
        phase: 'offline',
        email: session.email,
        account: this.state.phase === 'signed-in' ? this.state.account : null,
      });
      return null;
    }
  }

  plans(): Promise<PlansResponse> {
    return this.api.plans();
  }

  requestCode(email: string, locale: string, mode: 'signin' | 'signup' = 'signup') {
    return this.api.requestCode(email, locale, mode);
  }

  async verify(
    email: string,
    code: string,
    label: string,
    profile?: AccountProfile,
  ): Promise<'signed-in' | 'mfa'> {
    const result = await this.api.verify(email, code, label, profile);
    if ('mfaRequired' in result) {
      this.mfaTicket = result.ticket;
      return 'mfa';
    }
    await this.accept(result);
    return 'signed-in';
  }

  async completeMfa(code: string): Promise<void> {
    if (!this.mfaTicket) throw new ApiError(401, 'unauthorized');
    await this.accept(await this.api.completeMfa(this.mfaTicket, code));
    this.mfaTicket = null;
  }

  passkeySupported(): boolean {
    return (
      this.services.platform.capabilities.kind === 'web' &&
      typeof window !== 'undefined' &&
      typeof window.PublicKeyCredential === 'function' &&
      window.isSecureContext
    );
  }

  async passkeyLogin(label: string): Promise<void> {
    const { startAuthentication } = await import('@simplewebauthn/browser');
    const { challengeId, options } =
      await this.api.passkeyLoginOptions<
        Parameters<typeof startAuthentication>[0]['optionsJSON']
      >();
    const response = await startAuthentication({ optionsJSON: options });
    await this.accept(await this.api.passkeyLogin(challengeId, response, label));
  }

  passkeys() {
    return this.api.passkeys(this.sessionToken());
  }

  async addPasskey(name: string) {
    const { startRegistration } = await import('@simplewebauthn/browser');
    const token = this.sessionToken();
    const { challengeId, options } =
      await this.api.passkeyRegistrationOptions<
        Parameters<typeof startRegistration>[0]['optionsJSON']
      >(token);
    const response = await startRegistration({ optionsJSON: options });
    return this.api.registerPasskey(token, challengeId, response, name);
  }

  renamePasskey(id: string, name: string) {
    return this.api.renamePasskey(this.sessionToken(), id, name);
  }

  removePasskey(id: string) {
    return this.api.removePasskey(this.sessionToken(), id);
  }

  mfaSetup() {
    return this.api.mfaSetup(this.sessionToken());
  }

  async mfaEnable(code: string) {
    const result = await this.api.mfaEnable(this.sessionToken(), code);
    await this.refresh();
    return result;
  }

  async mfaDisable(code: string): Promise<void> {
    await this.api.mfaDisable(this.sessionToken(), code);
    await this.refresh();
  }

  private async accept(result: LoginResult): Promise<void> {
    const fromShare = useUi.getState().dialog?.type === 'acceptShare';
    if (this.services.isClosed) throw new DomainError('vault.locked');
    const session = {
      token: result.token,
      email: result.account.email,
      expiresAt: result.expiresAt,
    };
    await this.services.repository.setMeta(SESSION_META, session);
    if (this.services.isClosed) return;
    this.session = session;
    if (this.external) window.addEventListener('focus', this.onFocus);
    this.set({ phase: 'signed-in', email: result.account.email, account: result.account });
    this.services.sync.retryIfBlocked();
    if (!fromShare && !this.services.isClosed) showWelcomeOnce(result.account.id);
  }

  async logout(): Promise<void> {
    const token = this.session?.token;
    await this.clear();
    if (token) await this.api.logout(token).catch(() => undefined);
  }

  private async clear(): Promise<void> {
    this.session = null;
    this.entitlements.clear();
    if (!this.services.isClosed)
      await this.services.repository.setMeta(SESSION_META, null).catch(() => undefined);
    this.set({ phase: 'signed-out' });
  }

  async entitlement(vaultId: string, force = false): Promise<string> {
    const session = this.session;
    const token = this.sessionToken();
    const cached = this.entitlements.get(vaultId);
    if (!force && cached && cached.expiresAt - ENTITLEMENT_MARGIN > Date.now()) return cached.token;
    const grant = await this.api.entitlement(token, vaultId);
    if (this.services.isClosed || this.session !== session) throw new ApiError(401, 'unauthorized');
    this.entitlements.set(vaultId, { token: grant.token, expiresAt: grant.expiresAt });
    return grant.token;
  }

  async updateProfile(profile: AccountProfile): Promise<void> {
    const session = this.session;
    const account = await this.api.updateProfile(this.sessionToken(), profile);
    if (!this.services.isClosed && this.session === session)
      this.set({ phase: 'signed-in', email: account.email, account });
  }

  access() {
    return this.api.access(this.sessionToken());
  }
  updateAccess(policy: RegionPolicy) {
    return this.api.updateAccess(this.sessionToken(), policy);
  }

  sessions() {
    return this.api.sessions(this.sessionToken());
  }

  revokeOtherSessions() {
    return this.api.revokeOtherSessions(this.sessionToken());
  }

  createVault(deviceName: string) {
    return this.api.createVault(this.sessionToken(), deviceName);
  }

  private async redirect(url: string): Promise<void> {
    if (!isSafeRedirect(url)) throw new ApiError(502, 'billing_unavailable');
    if (this.external) {
      await this.services.platform.openExternal(url);
      return;
    }
    location.assign(url);
  }

  async checkout(planId: string): Promise<void> {
    const back = `${location.origin}${location.pathname}`;
    const { url } = this.external
      ? await this.api.checkout(this.sessionToken(), planId)
      : await this.api.checkout(
          this.sessionToken(),
          planId,
          `${back}?billing=success`,
          `${back}?billing=canceled`,
        );
    await this.redirect(url);
  }

  async portal(): Promise<void> {
    const { url } = await this.api.portal(
      this.sessionToken(),
      this.external ? undefined : `${location.origin}${location.pathname}`,
    );
    await this.redirect(url);
  }

  async exportData(): Promise<'saved' | 'cancelled'> {
    const blob = await this.api.exportData(this.sessionToken());
    return this.services.platform.saveFile({
      suggestedName: 'omnory-account.json',
      mime: 'application/json',
      data: new Uint8Array(await blob.arrayBuffer()),
    });
  }

  async deleteAccount(confirm: string): Promise<void> {
    await this.api.deleteAccount(this.sessionToken(), confirm);
    await this.services.sync.forget();
    await this.clear();
  }

  invalidateEntitlements(): void {
    this.entitlements.clear();
  }

  async afterBillingChange(): Promise<void> {
    this.entitlements.clear();
    await this.refresh();
    this.services.sync.retryIfBlocked();
  }
}
