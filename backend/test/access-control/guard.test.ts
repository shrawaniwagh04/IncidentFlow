import type { Express } from "express";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { Client, harness, seedUser, signedInClient } from "./helpers.js";
import { authenticated, getCurrentUser, getUser, getUsers, listRoutes, lookupUsers, requireRole } from "../../src/modules/access-control/index.js";
import { ANY_ROLE, type Role } from "../../src/modules/access-control/types.js";

const extra = (app: Express) => {
  app.post("/api/_t/declare", requireRole("admin", "responder"), (req, res) => {
    // a client-supplied actor must be ignored (REQ-11)
    res.json({ actor: getCurrentUser().id, bodyActor: req.body.actorId });
  });
  app.get("/api/_t/read", authenticated(), (_q, r) => { r.json({ ok: true }); });
};

describe("guard", () => {
  // TC-23
  it("returns 401 without a session and 403 for the wrong role", async () => {
    const h = harness({ extra });
    expect((await request(h.app).post("/api/_t/declare").send({})).status).toBe(401);
    const s = await signedInClient(h, await seedUser(h, { role: "stakeholder" }));
    const res = await s.post("/api/_t/declare", {});
    expect(res.status).toBe(403);
    expect(res.body.message).toContain("stakeholder"); // UX-4
  });

  // TC-25
  it("ignores a client-supplied actor id", async () => {
    const h = harness({ extra });
    const me = await seedUser(h, { role: "responder" });
    const other = await seedUser(h, { role: "admin" });
    const c = await signedInClient(h, me);
    const res = await c.post("/api/_t/declare", { actorId: other.id });
    expect(res.body.actor).toBe(me.id);
  });

  // TC-14
  it("applies a role change on the user's very next request", async () => {
    const h = harness({ extra });
    const r = await seedUser(h, { role: "responder" });
    const c = await signedInClient(h, r);
    expect((await c.post("/api/_t/declare", {})).status).toBe(200);
    await h.store.updateUser(r.id, { role: "stakeholder" }, new Date(h.now.t));
    expect((await c.post("/api/_t/declare", {})).status).toBe(403);
  });

  // TC-22: deny by default
  it("route-coverage: every registered route has a guard rule", async () => {
    const h = harness({ extra });
    const routes = listRoutes(h.app);
    expect(routes.length).toBeGreaterThan(10);
    expect(routes.filter((r) => !r.rule)).toEqual([]);
  });

  it("route-coverage detects a route registered without a guard", async () => {
    const h = harness({ extra: (app) => { app.get("/api/_t/naked", (_q, r) => { r.end(); }); } });
    expect(listRoutes(h.app).filter((r) => !r.rule).map((r) => r.path)).toEqual(["/api/_t/naked"]);
  });

  it("answers an unknown path with 404 and no data", async () => {
    const h = harness();
    expect((await request(h.app).get("/api/nope")).status).toBe(404);
  });
});

// TC-21: permission matrix for every route in this module
describe("permission matrix", () => {
  const A = ["admin"] as Role[];
  const matrix: { method: "get" | "post" | "patch"; path: string; roles: readonly Role[]; body?: object }[] = [
    { method: "get", path: "/api/me", roles: ANY_ROLE },
    { method: "get", path: "/api/users/lookup?q=u", roles: ANY_ROLE },
    { method: "get", path: "/api/users/00000000-0000-4000-8000-000000000000", roles: ANY_ROLE }, // 404 for authed
    { method: "get", path: "/api/users", roles: A },
    { method: "get", path: "/api/users/audit", roles: A },
    { method: "post", path: "/api/users", roles: A, body: { email: "new@org.com", role: "responder" } },
    { method: "patch", path: "/api/users/00000000-0000-4000-8000-000000000000", roles: A, body: { version: 1, role: "admin" } },
  ];
  for (const role of ["admin", "responder", "stakeholder"] as Role[]) {
    it(`matches the design matrix for ${role}`, async () => {
      const h = harness();
      const c = await signedInClient(h, await seedUser(h, { role }));
      for (const m of matrix) {
        const res = await c[m.method](m.path, ...(m.method === "get" ? [] : [m.body!]) as [any]);
        if (m.roles.includes(role)) expect(res.status, `${role} ${m.method} ${m.path}`).not.toBe(403);
        else expect(res.status, `${role} ${m.method} ${m.path}`).toBe(403);
      }
    });
  }
  it("rejects anonymous callers on every non-public route with 401", async () => {
    const h = harness();
    for (const m of matrix) {
      expect((await request(h.app)[m.method](m.path).send(m.body ?? {})).status, m.path).toBe(401);
    }
    expect((await request(h.app).get("/health")).status).toBe(200);
  });
});

describe("identity interface", () => {
  // TC-24 + TC-18
  it("getUser includes deactivated users; lookup is minimal and honours activeOnly; getUsers batches", async () => {
    const h = harness();
    const a = await seedUser(h, { name: "Ann Active", email: "ann@org.com" });
    const d = await seedUser(h, { name: "Dan Gone", email: "dan@org.com", status: "deactivated" });
    expect(await getUser(d.id)).toMatchObject({ displayName: "Dan Gone", status: "deactivated" });
    expect(await getUser("00000000-0000-4000-8000-000000000000")).toBeNull();
    const act = await lookupUsers("an", { activeOnly: true });
    expect(act.map((u) => u.id)).toEqual([a.id]);
    expect(Object.keys(act[0]!).sort()).toEqual(["displayName", "email", "id"]);
    expect((await lookupUsers("an", { activeOnly: false })).length).toBe(2);
    expect((await getUsers([a.id, d.id, a.id])).length).toBe(2);
  });

  it("getCurrentUser outside a request is a 401", () => {
    expect(() => getCurrentUser()).toThrow();
  });
});

describe("security headers & CSRF (TC-30)", () => {
  it("blocks a cookie-authenticated write without the CSRF token", async () => {
    const h = harness({ extra });
    const c = await signedInClient(h, await seedUser(h, { role: "responder" }));
    const res = await c.post("/api/_t/declare", {}, undefined, false);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("csrf");
    const bad = await c.post("/api/_t/declare", {}, { "x-csrf-token": "wrong" }, false);
    expect(bad.status).toBe(403);
  });

  it("sets hardening headers", async () => {
    const h = harness();
    const res = await request(h.app).get("/health");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});

// TC-31
describe("rate limiting", () => {
  it("returns 429 after the threshold of rapid failed callbacks", async () => {
    const h = harness({ limit: 30 });
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await request(h.app).get("/api/auth/callback?state=x")).status;
    expect(last).toBe(429);
  });
});

void Client;

describe("dev identity stub (T-7)", () => {
  it("resolves x-dev-user only when enabled, never for deactivated users", async () => {
    const h = harness({ extra });
    const u = await seedUser(h, { email: "dev@org.com", role: "responder" });
    const off = await request(h.app).post("/api/_t/declare").set("x-dev-user", u.email).send({});
    expect(off.status).toBe(401);
    h.rt.config.devIdentityStub = true;
    const on = await request(h.app).post("/api/_t/declare").set("x-dev-user", u.email).send({});
    expect(on.status).toBe(200);
    expect(on.body.actor).toBe(u.id);
    await h.store.updateUser(u.id, { status: "deactivated" }, new Date());
    expect((await request(h.app).post("/api/_t/declare").set("x-dev-user", u.email).send({})).status).toBe(401);
  });
});
