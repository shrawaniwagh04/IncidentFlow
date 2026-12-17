import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../../src/modules/access-control/config.js";

const ok = {
  DATABASE_URL: "postgres://x", COOKIE_SECRET: "s".repeat(40),
  OIDC_CLIENT_ID: "id", OIDC_CLIENT_SECRET: "super-secret-value", OIDC_REDIRECT_URI: "http://x/cb",
};

describe("config loader (T-1)", () => {
  it("loads valid env with the decided session lifetimes", () => {
    const c = loadConfig(ok);
    expect(c.sessionIdleMs).toBe(8 * 3_600_000);
    expect(c.sessionAbsoluteMs).toBe(24 * 3_600_000);
    expect(c.oidc?.issuer).toBe("https://accounts.google.com");
  });

  // TC-29
  it("fails on a missing secret without echoing any value", () => {
    const env = { ...ok, OIDC_CLIENT_SECRET: "" };
    expect(() => loadConfig(env)).toThrow(ConfigError);
    try { loadConfig(env); } catch (e) {
      const m = (e as Error).message;
      expect(m).toContain("OIDC_CLIENT_SECRET");
      for (const v of [ok.DATABASE_URL, ok.COOKIE_SECRET, "super-secret-value"]) expect(m).not.toContain(v);
    }
  });

  it("rejects a short cookie secret without echoing it", () => {
    try { loadConfig({ ...ok, COOKIE_SECRET: "short-secret" }); expect.unreachable(); } catch (e) {
      expect((e as Error).message).not.toContain("short-secret");
    }
  });

  // TC-38
  it("refuses the dev identity stub in production", () => {
    expect(() => loadConfig({ DATABASE_URL: "x", COOKIE_SECRET: "s".repeat(40), DEV_IDENTITY_STUB: "true", NODE_ENV: "production" }))
      .toThrow(/DEV_IDENTITY_STUB/);
    expect(loadConfig({ DATABASE_URL: "x", COOKIE_SECRET: "s".repeat(40), DEV_IDENTITY_STUB: "true" }).devIdentityStub).toBe(true);
  });

  it("refuses insecure cookies in production", () => {
    expect(() => loadConfig({ ...ok, NODE_ENV: "production", COOKIE_SECURE: "false" })).toThrow(/COOKIE_SECURE/);
  });
});
