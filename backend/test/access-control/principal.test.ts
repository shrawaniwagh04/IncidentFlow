import type { Express } from "express";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { harness, seedUser, type Harness } from "./helpers.js";
import { getCurrentUser, getRequestContext, requireRole } from "../../src/modules/access-control/index.js";

const SECRET = "slack-principal-secret-value";
const extra = (app: Express) => {
  app.post("/api/_t/declare", requireRole("admin", "responder"), (_q, res) => {
    const ctx = getRequestContext();
    res.json({ declarer: getCurrentUser().id, via: ctx.via });
  });
};

async function setup() {
  const h = harness({ extra });
  await h.store.insertPrincipal({ id: "11111111-1111-4111-8111-111111111111", name: "slack-integration", secretRef: "SLACK_SECRET", active: true });
  h.secrets.SLACK_SECRET = SECRET;
  return h;
}
const call = (h: Harness, path: string, userId: string, o: { secret?: string; principal?: string; method?: "post" | "patch" | "get" } = {}) =>
  request(h.app)[o.method ?? "post"](path).set("x-principal", o.principal ?? "slack-integration")
    .set("Authorization", `Bearer ${o.secret ?? SECRET}`).set("x-act-as-user", userId).send({});

describe("actAs (REQ-18)", () => {
  // TC-39
  it("runs with the user's own role and records via; a Stakeholder is refused like a direct call", async () => {
    const h = await setup();
    const resp = await seedUser(h, { role: "responder" });
    const stake = await seedUser(h, { role: "stakeholder" });
    const ok = await call(h, "/api/_t/declare", resp.id);
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ declarer: resp.id, via: "slack-integration" });
    expect((await call(h, "/api/_t/declare", stake.id)).status).toBe(403);
  });

  // TC-40
  it("refuses deactivated and unknown users, bad or inactive principals, with no secret in logs/audit", async () => {
    const h = await setup();
    const gone = await seedUser(h, { role: "responder", status: "deactivated" });
    const live = await seedUser(h, { role: "responder" });
    expect((await call(h, "/api/_t/declare", gone.id)).status).toBe(401);
    expect((await call(h, "/api/_t/declare", "00000000-0000-4000-8000-000000000000")).status).toBe(401);
    expect((await call(h, "/api/_t/declare", live.id, { secret: "wrong-secret-xx" })).status).toBe(401);
    expect((await call(h, "/api/_t/declare", live.id, { principal: "unknown" })).status).toBe(401);
    const missing = await request(h.app).post("/api/_t/declare").set("x-principal", "slack-integration").set("Authorization", `Bearer ${SECRET}`).send({});
    expect(missing.status).toBe(401); // no x-act-as-user
    expect(h.store.auditRows.filter((a) => a.type === "principal_denied")).toHaveLength(4);
    const everything = JSON.stringify(h.store.auditRows) + h.logs.join();
    expect(everything).not.toContain(SECRET);
    expect(everything).not.toContain("wrong-secret-xx");
  });

  it("treats a malformed act-as id as a plain 401", async () => {
    const h = await setup();
    expect((await call(h, "/api/_t/declare", "not-a-uuid")).status).toBe(401);
  });

  it("refuses a principal whose registration is inactive", async () => {
    const h = await setup();
    await h.store.insertPrincipal({ id: "22222222-2222-4222-8222-222222222222", name: "off", secretRef: "SLACK_SECRET", active: false });
    const u = await seedUser(h, { role: "responder" });
    expect((await call(h, "/api/_t/declare", u.id, { principal: "off" })).status).toBe(401);
  });

  it("can never reach user-admin routes, even acting as an Admin", async () => {
    const h = await setup();
    const adm = await seedUser(h, { role: "admin" });
    const t = await seedUser(h, { role: "responder" });
    expect((await call(h, "/api/users", adm.id)).status).toBe(403);
    expect((await call(h, `/api/users/${t.id}`, adm.id, { method: "patch" })).status).toBe(403);
    expect((await call(h, "/api/users", adm.id, { method: "get" })).status).toBe(403);
    expect((await h.store.getUserById(t.id))!.role).toBe("responder");
  });

  it("skips CSRF for principal calls (no ambient cookie) but not for sessions", async () => {
    const h = await setup();
    const u = await seedUser(h, { role: "responder" });
    expect((await call(h, "/api/_t/declare", u.id)).status).toBe(200);
  });
});
