import { z } from "zod";

export class ConfigError extends Error {}

export interface AccessControlConfig {
  nodeEnv: string;
  databaseUrl: string;
  appBaseUrl: string;
  oidc: { issuer: string; clientId: string; clientSecret: string; redirectUri: string; providerName: string } | null;
  cookieSecret: string;
  cookieSecure: boolean;
  sessionIdleMs: number;
  sessionAbsoluteMs: number;
  initialAdminEmail: string | null;
  devIdentityStub: boolean;
}

const HOUR = 3_600_000;

/**
 * Reads config from env. Errors name the variables only and never echo values (REQ-13, TC-29).
 */
export function loadConfig(env: Record<string, string | undefined>): AccessControlConfig {
  const nodeEnv = env.NODE_ENV ?? "development";
  const stub = env.DEV_IDENTITY_STUB === "true";
  const problems: string[] = [];
  const need = (name: string, min = 1) => {
    const v = env[name];
    if (!v || v.length < min) problems.push(min > 1 ? `${name} (at least ${min} characters)` : name);
    return v ?? "";
  };

  const databaseUrl = need("DATABASE_URL");
  const cookieSecret = need("COOKIE_SECRET", 32);
  const oidcVars = stub
    ? null
    : {
        issuer: env.OIDC_ISSUER || "https://accounts.google.com",
        clientId: need("OIDC_CLIENT_ID"),
        clientSecret: need("OIDC_CLIENT_SECRET"),
        redirectUri: need("OIDC_REDIRECT_URI"),
        providerName: env.OIDC_PROVIDER_NAME || "Google",
      };

  if (stub && nodeEnv === "production") problems.push("DEV_IDENTITY_STUB must not be enabled in production");
  const cookieSecure = env.COOKIE_SECURE ? env.COOKIE_SECURE !== "false" : true;
  if (!cookieSecure && nodeEnv === "production") problems.push("COOKIE_SECURE=false is not allowed in production");

  const initialAdminEmail = env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase() || null;
  if (initialAdminEmail && !z.email().safeParse(initialAdminEmail).success) problems.push("INITIAL_ADMIN_EMAIL (not a valid email)");

  if (problems.length) throw new ConfigError(`Invalid configuration: ${problems.join("; ")}`);

  return {
    nodeEnv,
    databaseUrl,
    appBaseUrl: env.APP_BASE_URL || "http://localhost:5173",
    oidc: oidcVars,
    cookieSecret,
    cookieSecure,
    sessionIdleMs: Number(env.SESSION_IDLE_HOURS ?? 8) * HOUR, // decided 2026-12-17: 8 h idle
    sessionAbsoluteMs: Number(env.SESSION_ABSOLUTE_HOURS ?? 24) * HOUR, // 24 h absolute
    initialAdminEmail,
    devIdentityStub: stub,
  };
}
