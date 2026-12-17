import * as oidc from "openid-client";

export interface IdpIdentity { subject: string; email: string; emailVerified: boolean; name: string }

/** State kept (signed, in a short-lived cookie) between /auth/login and /auth/callback. */
export interface LoginTx { state: string; nonce: string; codeVerifier: string; returnTo: string; exp: number }

/** Callback failed validation (state, nonce, signature, expiry, audience). */
export class IdpValidationError extends Error {}
/** IdP could not be reached or timed out (REQ-17). */
export class IdpUnavailableError extends Error {}

/** Hides OIDC vs SAML (ADR-4). */
export interface IdpAdapter {
  start(returnTo: string): Promise<{ url: string; tx: LoginTx }>;
  complete(currentUrl: URL, tx: LoginTx): Promise<IdpIdentity>;
}

const IDP_TIMEOUT_MS = 5000;
const TX_TTL_MS = 10 * 60_000;

function withTimeout<T>(p: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, rej) => {
    timer = setTimeout(() => rej(new IdpUnavailableError("IdP timed out")), IDP_TIMEOUT_MS);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

function classify(e: unknown): never {
  if (e instanceof IdpUnavailableError || e instanceof IdpValidationError) throw e;
  if (e instanceof oidc.ClientError || e instanceof oidc.AuthorizationResponseError) {
    throw new IdpValidationError("IdP response failed validation");
  }
  // network failure, DNS, 5xx from the IdP
  throw new IdpUnavailableError("IdP unavailable");
}

/** Google (or any standards-compliant) OIDC provider using authorization code + PKCE. */
export class OidcAdapter implements IdpAdapter {
  private config: Promise<oidc.Configuration> | null = null;

  constructor(private opts: { issuer: string; clientId: string; clientSecret: string; redirectUri: string }) {}

  private getConfig() {
    // A failed discovery is not cached, so a retry after an IdP outage works.
    this.config ??= withTimeout(
      oidc.discovery(new URL(this.opts.issuer), this.opts.clientId, this.opts.clientSecret),
    ).catch((e) => { this.config = null; return classify(e); });
    return this.config;
  }

  async start(returnTo: string) {
    const config = await this.getConfig();
    const tx: LoginTx = {
      state: oidc.randomState(), nonce: oidc.randomNonce(), codeVerifier: oidc.randomPKCECodeVerifier(),
      returnTo, exp: Date.now() + TX_TTL_MS,
    };
    const url = oidc.buildAuthorizationUrl(config, {
      redirect_uri: this.opts.redirectUri, scope: "openid email profile", state: tx.state, nonce: tx.nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(tx.codeVerifier), code_challenge_method: "S256",
    });
    return { url: url.href, tx };
  }

  async complete(currentUrl: URL, tx: LoginTx): Promise<IdpIdentity> {
    try {
      const config = await this.getConfig();
      // openid-client derives redirect_uri from the URL it is given, so rebuild it from the
      // registered redirect URI (the request URL behind a proxy would not match what the IdP has).
      const callbackUrl = new URL(this.opts.redirectUri);
      callbackUrl.search = currentUrl.search;
      const tokens = await withTimeout(
        oidc.authorizationCodeGrant(config, callbackUrl, {
          pkceCodeVerifier: tx.codeVerifier, expectedState: tx.state, expectedNonce: tx.nonce, idTokenExpected: true,
        }),
      );
      const c = tokens.claims();
      if (!c?.sub) throw new IdpValidationError("missing subject");
      const email = typeof c.email === "string" ? c.email : "";
      return {
        subject: c.sub, email, emailVerified: c.email_verified === true,
        name: typeof c.name === "string" && c.name ? c.name : email.split("@")[0] ?? "",
      };
    } catch (e) {
      return classify(e);
    }
  }
}

/** Only same-origin relative paths are allowed as return targets (no open redirect). */
export function safeReturnTo(value: unknown): string {
  if (typeof value !== "string") return "/";
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\") || /[\r\n]/.test(value)) return "/";
  return value;
}
