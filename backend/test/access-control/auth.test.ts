import { describe, expect, it } from "vitest";
import request from "supertest";
import { Client, harness, seedUser, signedInClient } from "./helpers.js";
import { seedInitialAdmin } from "../../src/modules/access-control/userService.js";

const id = (u: { subject?: string; email: string }) => ({ subject: u.subject ?? "sub-new", email: u.email, emailVerified: true, name: "N" });

describe("SSO sign-in", () => {
  // TC-1
  it("signs in an invited user: session, active, subject stored", async () => {
    const h = harness();
    const p = await seedUser(h, { email: "p@org.com", status: "invited", subject: null });
    const c = new Client(h.app);
    const res = await c.signIn(h, id({ email: "P@Org.com", subject: "g-123" }));
    expect(res.status).toBe(200);
    const u = (await h.store.getUserById(p.id))!;
    expect(u.status).toBe("active");
    expect(u.idpSubject).toBe("g-123");
    expect((await c.get("/api/me")).body).toMatchObject({ email: "p@org.com", role: "responder" });
    expect(h.store.auditRows.some((a) => a.type === "login_success" && a.actorId === p.id)).toBe(true);
  });

  // TC-2
  it("has no local password route", async () => {
    const h = harness();
    for (const path of ["/api/auth/password", "/api/login", "/api/auth/reset-password"]) {
      expect((await request(h.app).post(path).send({ password: "x" })).status).toBe(404);
    }
  });

  // TC-3 + R-T2
  it("denies an uninvited user with the generic message and no session", async () => {
    const h = harness();
    const c = new Client(h.app);
    const res = await c.signIn(h, id({ email: "stranger@org.com" }));
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ code: "access_denied", message: "You don't have access; ask an Admin." });
    expect(c.jar.if_session).toBeUndefined();
    expect(h.store.sessionRows.size).toBe(0);
    expect(h.store.auditRows.find((a) => a.type === "login_denied")?.detail).toBe("not_invited");
  });

  // TC-4 + R-T2: same body for deactivated
  it("denies a deactivated user identically", async () => {
    const h = harness();
    const d = await seedUser(h, { email: "d@org.com", status: "deactivated", subject: "g-d" });
    const a = await new Client(h.app).signIn(h, id({ email: d.email, subject: "g-d" }));
    const b = await new Client(h.app).signIn(h, id({ email: "nobody@org.com" }));
    expect(a.status).toBe(403);
    expect(a.body).toEqual(b.body);
    expect(h.store.sessionRows.size).toBe(0);
    expect(h.store.auditRows.filter((x) => x.type === "login_denied").map((x) => x.detail)).toEqual(["deactivated", "not_invited"]);
  });

  // TC-5
  it("denies an unverified IdP email", async () => {
    const h = harness();
    await seedUser(h, { email: "u@org.com", status: "invited", subject: null });
    const res = await new Client(h.app).signIn(h, { subject: "s", email: "u@org.com", emailVerified: false, name: "U" });
    expect(res.status).toBe(403);
  });

  // TC-7
  it("matches by subject after the email changed at the IdP", async () => {
    const h = harness();
    const u = await seedUser(h, { email: "old@org.com", subject: "g-77" });
    const res = await new Client(h.app).signIn(h, id({ email: "new@org.com", subject: "g-77" }));
    expect(res.status).toBe(200);
    expect(h.store.auditRows.find((a) => a.type === "login_success")?.actorId).toBe(u.id);
  });

  it("denies an email match when the account is bound to a different IdP subject", async () => {
    const h = harness();
    await seedUser(h, { email: "a@org.com", subject: "g-1" });
    expect((await new Client(h.app).signIn(h, id({ email: "a@org.com", subject: "g-attacker" }))).status).toBe(403);
  });

  // TC-6 (split per R-T4)
  it("rejects a tampered or replayed state", async () => {
    const h = harness();
    await seedUser(h, { email: "a@org.com", subject: "g-1" });
    h.idp.next = id({ email: "a@org.com", subject: "g-1" });
    const c = new Client(h.app);
    await c.get("/api/auth/login");
    const res = await c.get("/api/auth/callback?code=x&state=forged");
    expect(res.status).toBe(400);
    expect(c.jar.if_session).toBeUndefined();
    expect(h.store.auditRows.at(-1)).toMatchObject({ type: "login_error", detail: "invalid_state" });
  });

  it("rejects a replayed callback (transaction cookie is single use)", async () => {
    const h = harness();
    await seedUser(h, { email: "a@org.com", subject: "g-1" });
    h.idp.next = id({ email: "a@org.com", subject: "g-1" });
    const c = new Client(h.app);
    const start = await c.get("/api/auth/login");
    const state = new URL(start.headers.location!).searchParams.get("state")!;
    const saved = { ...c.jar };
    expect((await c.get(`/api/auth/callback?code=x&state=${state}`)).status).toBe(200);
    const replay = new Client(h.app);
    expect((await replay.get(`/api/auth/callback?code=x&state=${state}`)).status).toBe(400);
    expect(saved.if_login_tx).toBeDefined();
  });

  it("rejects an expired login transaction", async () => {
    const h = harness();
    await seedUser(h, { email: "a@org.com", subject: "g-1" });
    h.idp.next = id({ email: "a@org.com", subject: "g-1" });
    const c = new Client(h.app);
    const start = await c.get("/api/auth/login");
    const state = new URL(start.headers.location!).searchParams.get("state")!;
    h.now.t += 11 * 60_000; // login transaction lives 10 minutes
    expect((await c.get(`/api/auth/callback?code=x&state=${state}`)).status).toBe(400);
  });

  it("rejects a forged transaction cookie", async () => {
    const h = harness();
    const c = new Client(h.app);
    c.jar.if_login_tx = "eyJzdGF0ZSI6ImEifQ.AAAA";
    expect((await c.get("/api/auth/callback?code=x&state=a")).status).toBe(400);
  });

  it("rejects IdP validation failures (nonce / signature / expiry)", async () => {
    const h = harness();
    const c = new Client(h.app);
    h.idp.next = "validation";
    const start = await c.get("/api/auth/login");
    const state = new URL(start.headers.location!).searchParams.get("state")!;
    const res = await c.get(`/api/auth/callback?code=x&state=${state}`);
    expect(res.status).toBe(400);
    expect(c.jar.if_session).toBeUndefined();
  });

  // TC-33 (IdP outage part)
  it("keeps existing sessions working and shows a retryable error on new sign-in while the IdP is down", async () => {
    const h = harness();
    const u = await seedUser(h, { role: "responder" });
    const c = await signedInClient(h, u);
    h.idp.next = "unavailable";
    const fresh = new Client(h.app);
    const start = await fresh.get("/api/auth/login");
    const state = new URL(start.headers.location!).searchParams.get("state")!;
    const res = await fresh.get(`/api/auth/callback?code=x&state=${state}`);
    expect(res.status).toBe(503);
    expect(res.body.code).toBe("idp_unavailable");
    expect(h.store.auditRows.at(-1)).toMatchObject({ type: "login_error", detail: "idp_unavailable" });
    expect((await c.get("/api/me")).status).toBe(200);
  });

  it("redirects browsers to the login page with a coded error", async () => {
    const h = harness();
    h.idp.next = id({ email: "nobody@org.com" });
    const start = await request(h.app).get("/api/auth/login");
    const state = new URL(start.headers.location!).searchParams.get("state")!;
    const cookie = (start.headers["set-cookie"] as unknown as string[])[0]!.split(";")[0]!;
    const res = await request(h.app).get(`/api/auth/callback?code=x&state=${state}`).set("Accept", "text/html").set("Cookie", cookie);
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe("http://app.test/login?error=denied");
  });

  // R-UX2
  it("keeps a same-origin returnTo and drops an open redirect", async () => {
    const h = harness();
    await seedUser(h, { email: "a@org.com", subject: "g-1" });
    h.idp.next = id({ email: "a@org.com", subject: "g-1" });
    const good = new Client(h.app);
    const loc = (await good.get("/api/auth/login?returnTo=/incidents/INC-4")).headers.location!;
    const res = await good.get(`/api/auth/callback?code=x&state=${new URL(loc).searchParams.get("state")}`);
    expect(res.body.returnTo).toBe("/incidents/INC-4");

    const bad = new Client(h.app);
    const loc2 = (await bad.get("/api/auth/login?returnTo=//evil.com")).headers.location!;
    const res2 = await bad.get(`/api/auth/callback?code=x&state=${new URL(loc2).searchParams.get("state")}`);
    expect(res2.body.returnTo).toBe("/");
  });
});

describe("sessions", () => {
  // TC-8
  it("sets Secure, HttpOnly, SameSite cookies and stores only a hash", async () => {
    const h = harness({ cookieSecure: true });
    await seedUser(h, { email: "a@org.com", subject: "g-1" });
    h.idp.next = id({ email: "a@org.com", subject: "g-1" });
    const c = new Client(h.app);
    const start = await c.get("/api/auth/login");
    const sc = (start.headers["set-cookie"] as unknown as string[]).join(";");
    expect(sc).toMatch(/HttpOnly/); expect(sc).toMatch(/Secure/); expect(sc).toMatch(/SameSite=Lax/);
    const state = new URL(start.headers.location!).searchParams.get("state")!;
    const res = await c.get(`/api/auth/callback?code=x&state=${state}`);
    const cookies = res.headers["set-cookie"] as unknown as string[];
    const session = cookies.find((x) => x.startsWith("if_session="))!;
    expect(session).toMatch(/HttpOnly/); expect(session).toMatch(/Secure/); expect(session).toMatch(/SameSite=Lax/);
    expect(cookies.find((x) => x.startsWith("if_csrf="))).not.toMatch(/HttpOnly/);
    expect(res.headers["strict-transport-security"]).toBeDefined();
    const token = c.jar.if_session!;
    expect([...h.store.sessionRows.keys()]).not.toContain(token);
  });

  // TC-9
  it("expires after the idle and the absolute limit", async () => {
    const h = harness();
    const u = await seedUser(h);
    const idle = await signedInClient(h, u);
    h.now.t += 8 * 3_600_000 + 1000;
    expect((await idle.get("/api/me")).status).toBe(401);

    const abs = await signedInClient(h, u);
    for (let i = 0; i < 3; i++) { h.now.t += 7 * 3_600_000; expect((await abs.get("/api/me")).status).toBe(200); }
    h.now.t += 7 * 3_600_000; // 28 h since sign-in (> 24 h absolute), never idle > 8 h
    expect((await abs.get("/api/me")).status).toBe(401);
  });

  // TC-10
  it("logout revokes the session and is audited", async () => {
    const h = harness();
    const c = await signedInClient(h, await seedUser(h));
    const old = c.jar.if_session!;
    expect((await c.post("/api/auth/logout")).status).toBe(204);
    c.jar.if_session = old; // reuse the stolen cookie
    expect((await c.get("/api/me")).status).toBe(401);
    expect(h.store.auditRows.some((a) => a.type === "logout")).toBe(true);
  });
});

// TC-37
describe("initial admin seed", () => {
  it("seeds once and the seeded email can sign in as Admin", async () => {
    const h = harness();
    await seedInitialAdmin(h.rt, "Boss@Org.com");
    await seedInitialAdmin(h.rt, "boss@org.com");
    expect((await h.store.listUsers({ page: 1, pageSize: 10 })).total).toBe(1);
    const c = new Client(h.app);
    expect((await c.signIn(h, id({ email: "boss@org.com", subject: "g-boss" }))).status).toBe(200);
    expect((await c.get("/api/me")).body.role).toBe("admin");
  });
});
