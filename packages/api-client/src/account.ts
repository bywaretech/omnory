import { solveChallenge } from './challenge';
import { defaultFetcher, type Fetcher, joinUrl, request, requestJson } from './http';
import type {
  AccountSummary,
  AccountProfile,
  AccessSettings,
  RegionPolicy,
  CreatedVault,
  EntitlementGrant,
  LoginResult,
  MfaChallenge,
  MfaStatus,
  PasskeyChallenge,
  PasskeySummary,
  PlansResponse,
  SessionInfo,
} from './types';

export class AccountApi {
  constructor(
    private readonly baseUrl: string,
    private readonly fetcher: Fetcher = defaultFetcher,
  ) {}

  private url(path: string) {
    return joinUrl(this.baseUrl, path);
  }

  plans(): Promise<PlansResponse> {
    return requestJson(this.fetcher, this.url('/v1/plans'));
  }

  async requestCode(
    email: string,
    locale: string,
    mode: 'signin' | 'signup' = 'signup',
  ): Promise<{ sent: boolean; expiresInSeconds: number }> {
    const challenge = await requestJson<{ token: string; bits: number }>(
      this.fetcher,
      this.url('/v1/auth/challenge'),
    );
    const nonce = await solveChallenge(challenge.token, challenge.bits);
    return requestJson(this.fetcher, this.url('/v1/auth/code'), {
      method: 'POST',
      json: { email, locale, mode, challenge: challenge.token, nonce },
    });
  }

  verify(
    email: string,
    code: string,
    label: string,
    profile?: AccountProfile,
  ): Promise<LoginResult | MfaChallenge> {
    return requestJson(this.fetcher, this.url('/v1/auth/verify'), {
      method: 'POST',
      json: { email, code, label, profile },
    });
  }

  completeMfa(ticket: string, code: string): Promise<LoginResult> {
    return requestJson(this.fetcher, this.url('/v1/auth/mfa'), {
      method: 'POST',
      json: { ticket, code },
    });
  }

  mfaStatus(token: string): Promise<MfaStatus> {
    return requestJson(this.fetcher, this.url('/v1/account/mfa'), { token });
  }

  mfaSetup(token: string): Promise<{ secret: string; uri: string }> {
    return requestJson(this.fetcher, this.url('/v1/account/mfa/setup'), { method: 'POST', token });
  }

  mfaEnable(token: string, code: string): Promise<{ recoveryCodes: string[] }> {
    return requestJson(this.fetcher, this.url('/v1/account/mfa/enable'), {
      method: 'POST',
      token,
      json: { code },
    });
  }

  async mfaDisable(token: string, code: string): Promise<void> {
    await request(this.fetcher, this.url('/v1/account/mfa/disable'), {
      method: 'POST',
      token,
      json: { code },
    });
  }

  passkeyLoginOptions<T>(): Promise<PasskeyChallenge<T>> {
    return requestJson(this.fetcher, this.url('/v1/auth/passkeys/login/options'), {
      method: 'POST',
    });
  }

  passkeyLogin(challengeId: string, response: unknown, label: string): Promise<LoginResult> {
    return requestJson(this.fetcher, this.url('/v1/auth/passkeys/login'), {
      method: 'POST',
      json: { challengeId, response, label },
    });
  }

  async passkeys(token: string): Promise<PasskeySummary[]> {
    const result = await requestJson<{ passkeys: PasskeySummary[] }>(
      this.fetcher,
      this.url('/v1/account/passkeys'),
      { token },
    );
    return result.passkeys;
  }

  passkeyRegistrationOptions<T>(token: string): Promise<PasskeyChallenge<T>> {
    return requestJson(this.fetcher, this.url('/v1/account/passkeys/options'), {
      method: 'POST',
      token,
    });
  }

  registerPasskey(
    token: string,
    challengeId: string,
    response: unknown,
    name: string,
  ): Promise<PasskeySummary> {
    return requestJson(this.fetcher, this.url('/v1/account/passkeys'), {
      method: 'POST',
      token,
      json: { challengeId, response, name },
    });
  }

  async renamePasskey(token: string, id: string, name: string): Promise<void> {
    await request(this.fetcher, this.url(`/v1/account/passkeys/${encodeURIComponent(id)}`), {
      method: 'PUT',
      token,
      json: { name },
    });
  }

  async removePasskey(token: string, id: string): Promise<void> {
    await request(this.fetcher, this.url(`/v1/account/passkeys/${encodeURIComponent(id)}`), {
      method: 'DELETE',
      token,
    });
  }

  async logout(token: string): Promise<void> {
    await request(this.fetcher, this.url('/v1/auth/logout'), { method: 'POST', token });
  }

  sessions(token: string): Promise<{ sessions: SessionInfo[] }> {
    return requestJson(this.fetcher, this.url('/v1/auth/sessions'), { token });
  }

  revokeOtherSessions(token: string): Promise<{ revoked: number }> {
    return requestJson(this.fetcher, this.url('/v1/auth/sessions'), { method: 'DELETE', token });
  }

  me(token: string): Promise<AccountSummary> {
    return requestJson(this.fetcher, this.url('/v1/account'), { token });
  }

  updateProfile(token: string, profile: AccountProfile): Promise<AccountSummary> {
    return requestJson(this.fetcher, this.url('/v1/account/profile'), {
      method: 'PUT',
      token,
      json: profile,
    });
  }

  access(token: string): Promise<AccessSettings> {
    return requestJson(this.fetcher, this.url('/v1/account/access'), { token });
  }

  updateAccess(token: string, policy: RegionPolicy): Promise<AccessSettings> {
    return requestJson(this.fetcher, this.url('/v1/account/access'), {
      method: 'PUT',
      token,
      json: policy,
    });
  }

  createVault(token: string, deviceName: string): Promise<CreatedVault> {
    return requestJson(this.fetcher, this.url('/v1/account/vaults'), {
      method: 'POST',
      token,
      json: { deviceName },
    });
  }

  async deleteVault(token: string, vaultId: string): Promise<void> {
    await request(this.fetcher, this.url(`/v1/account/vaults/${vaultId}`), {
      method: 'DELETE',
      token,
    });
  }

  entitlement(token: string, vaultId: string, shareId?: string): Promise<EntitlementGrant> {
    return requestJson(this.fetcher, this.url('/v1/account/entitlements'), {
      method: 'POST',
      token,
      json: { vaultId, shareId },
    });
  }

  checkout(
    token: string,
    planId: string,
    successUrl?: string,
    cancelUrl?: string,
  ): Promise<{ url: string }> {
    return requestJson(this.fetcher, this.url('/v1/billing/checkout'), {
      method: 'POST',
      token,
      json: { planId, successUrl, cancelUrl },
    });
  }

  portal(token: string, returnUrl?: string): Promise<{ url: string }> {
    return requestJson(this.fetcher, this.url('/v1/billing/portal'), {
      method: 'POST',
      token,
      json: { returnUrl },
    });
  }

  async exportData(token: string): Promise<Blob> {
    return (await request(this.fetcher, this.url('/v1/account/export'), { token })).blob();
  }

  async deleteAccount(token: string, confirm: string): Promise<void> {
    await request(this.fetcher, this.url('/v1/account'), {
      method: 'DELETE',
      token,
      json: { confirm },
    });
  }
}
