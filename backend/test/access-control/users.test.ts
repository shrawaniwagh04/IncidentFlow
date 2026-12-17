import { describe, expect, it } from "vitest";
import request from "supertest";
import { harness, seedUser, signedInClient, type Harness } from "./helpers.js";
import { deliverPending } from "../../src/modules/access-control/outbox.js";
import { inviteUser, updateUser } from "../../src/modules/access-control/userService.js";

async function admin(h: Harness) {
  const a = await seedUser(h, { role: "admin", name: "Ada Admin" });
  return { a, c: await signedInClient(h, a) };
}

describe("invite", () => {
  // TC-11 + TC-26 + TC-32
  it("creates a pending user, audits, queues an event and sends the invite email", async () => {
    const h = harness();
    const { a, c } = await admin(h);
    const res = await c.post("/api/users", { email: "New@Org.com", role: "responder" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ email: "new@org.com", role: "responder", status: "invited", inviteEmailStatus: "sent" });
    expect(h.email.sent).toHaveLength(1);
    expect(h.email.sent[0]!.to).toBe("new@org.com");
    const audit = h.store.auditRows.find((e) => e.type === "invited")!;
    expect(audit).toMatchObject({ actorId: a.id, subjectEmail: "new@org.com", after: { role: "responder", status: "invited" } });
    expect(audit.at.toISOString()).toBe(new Date(h.now.t).toISOString());
    expect(h.store.outboxRows.map((o) => o.eventType)).toEqual(["user.invited"]);
  });

  // R-T1
  it("keeps the invite (201, pending) when the email send fails and records the failure", async () => {
    const h = harness();
    const { c } = await admin(h);
    h.email.failNext = true;
    const res = await c.post("/api/users", { email: "x@org.com", role: "stakeholder" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: "invited", inviteEmailStatus: "failed" });
  });

  // TC-12
  it("rejects a duplicate email case-insensitively, including deactivated users", async () => {
    const h = harness();
    const { c } = await admin(h);
    await seedUser(h, { email: "gone@org.com", status: "deactivated" });
    expect((await c.post("/api/users", { email: "a@x.com", role: "responder" })).status).toBe(201);
    expect((await c.post("/api/users", { email: "A@X.com", role: "responder" })).status).toBe(409);
    expect((await c.post("/api/users", { email: "GONE@org.com", role: "responder" })).status).toBe(409);
  });

  // TC-13
  it("returns 400 with field errors for a bad email or role", async () => {
    const h = harness();
    const { c } = await admin(h);
    const res = await c.post("/api/users", { email: "not-an-email", role: "ceo" });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.fields)).toEqual(expect.arrayContaining(["email", "role"]));
  });

  it("ignores a client-supplied actor on invite (TC-25)", async () => {
    const h = harness();
    const { a, c } = await admin(h);
    const other = await seedUser(h, { role: "admin" });
    await c.post("/api/users", { email: "q@org.com", role: "responder", actorId: other.id, invitedBy: other.id });
    expect(h.store.auditRows.find((e) => e.type === "invited")!.actorId).toBe(a.id);
  });
});

describe("role change", () => {
  // TC-15
  it("rejects demoting the last active Admin with 422 and changes nothing", async () => {
    const h = harness();
    const { a, c } = await admin(h);
    const res = await c.patch(`/api/users/${a.id}`, { version: a.version, role: "responder" });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("last_admin");
    expect((await h.store.getUserById(a.id))!.role).toBe("admin");
  });

  it("rejects deactivating the last active Admin", async () => {
    const h = harness();
    const { a, c } = await admin(h);
    expect((await c.patch(`/api/users/${a.id}`, { version: a.version, status: "deactivated" })).status).toBe(422);
  });

  it("allows demoting an Admin when another active Admin exists; invited admins do not count", async () => {
    const h = harness();
    const { a, c } = await admin(h);
    const pending = await seedUser(h, { role: "admin", status: "invited", subject: null });
    expect((await c.patch(`/api/users/${a.id}`, { version: a.version, role: "responder" })).status).toBe(422);
    void pending;
    const second = await seedUser(h, { role: "admin" });
    expect((await c.patch(`/api/users/${second.id}`, { version: second.version, role: "responder" })).status).toBe(200);
  });

  // TC-16 (serialised in the memory store; real row-lock concurrency is in store.knex.test.ts)
  it("keeps one Admin when two Admins are demoted at once", async () => {
    const h = harness();
    const a1 = await seedUser(h, { role: "admin" });
    const a2 = await seedUser(h, { role: "admin" });
    const results = await Promise.allSettled([
      updateUser(h.rt, { ...a1, role: "admin" }, a1.id, { version: a1.version, role: "responder" }),
      updateUser(h.rt, { ...a2, role: "admin" }, a2.id, { version: a2.version, role: "responder" }),
    ]);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect((await h.store.lockActiveAdmins()).length).toBe(1);
  });

  // TC-20
  it("returns 409 for a stale version", async () => {
    const h = harness();
    const { c } = await admin(h);
    const r = await seedUser(h, { role: "responder" });
    expect((await c.patch(`/api/users/${r.id}`, { version: r.version, role: "stakeholder" })).status).toBe(200);
    const stale = await c.patch(`/api/users/${r.id}`, { version: r.version, role: "admin" });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe("stale_version");
  });

  it("audits role_changed with before/after and queues an event", async () => {
    const h = harness();
    const { a, c } = await admin(h);
    const r = await seedUser(h, { role: "responder" });
    await c.patch(`/api/users/${r.id}`, { version: r.version, role: "stakeholder" });
    expect(h.store.auditRows.find((e) => e.type === "role_changed")).toMatchObject({
      actorId: a.id, before: { role: "responder" }, after: { role: "stakeholder" },
    });
    expect(h.store.outboxRows.at(-1)!.eventType).toBe("user.role_changed");
  });

  it("returns 404 for an unknown user and 400 for a body with no valid change field", async () => {
    const h = harness();
    const { c } = await admin(h);
    expect((await c.patch("/api/users/00000000-0000-4000-8000-000000000000", { version: 1, role: "admin" })).status).toBe(404);
    expect((await c.patch("/api/users/not-a-uuid", { version: 1, role: "admin" })).status).toBe(404);
    expect((await c.patch("/api/users/00000000-0000-4000-8000-000000000000", { version: 0 })).status).toBe(400);
  });
});

describe("deactivate / reactivate", () => {
  // TC-17 + S4
  it("revokes sessions immediately and keeps the user resolvable", async () => {
    const h = harness();
    const { c } = await admin(h);
    const r = await seedUser(h, { role: "responder", name: "Sam" });
    const rc = await signedInClient(h, r);
    expect((await rc.get("/api/me")).status).toBe(200);
    const res = await c.patch(`/api/users/${r.id}`, { version: r.version, status: "deactivated" });
    expect(res.status).toBe(200);
    expect((await rc.get("/api/me")).status).toBe(401);
    expect([...h.store.sessionRows.values()].filter((s) => s.userId === r.id).every((s) => s.revokedAt)).toBe(true);
    const profile = await c.get(`/api/users/${r.id}`);
    expect(profile.body).toMatchObject({ displayName: "Sam", status: "deactivated" });
    expect(h.store.auditRows.map((e) => e.type)).toContain("deactivated");
  });

  // TC-19
  it("reactivates so the user can sign in again (subject kept)", async () => {
    const h = harness();
    const { c } = await admin(h);
    const d = await seedUser(h, { email: "d@org.com", status: "deactivated", subject: "g-d" });
    const res = await c.patch(`/api/users/${d.id}`, { version: d.version, status: "active" });
    expect(res.body.status).toBe("active");
    const dc = await signedInClient(h, d);
    expect((await dc.get("/api/me")).status).toBe(200);
  });

  it("reactivating a never-signed-in user returns them to invited", async () => {
    const h = harness();
    const { c } = await admin(h);
    const d = await seedUser(h, { status: "deactivated", subject: null });
    expect((await c.patch(`/api/users/${d.id}`, { version: d.version, status: "active" })).body.status).toBe("invited");
  });

  it("rejects activating a user who is merely invited", async () => {
    const h = harness();
    const { c } = await admin(h);
    const p = await seedUser(h, { status: "invited", subject: null });
    expect((await c.patch(`/api/users/${p.id}`, { version: p.version, status: "active" })).status).toBe(400);
  });
});

describe("listing, lookup, audit", () => {
  it("lists with search, role and status filters and caps the page size", async () => {
    const h = harness();
    const { c } = await admin(h);
    await seedUser(h, { name: "Zed Responder", email: "zed@org.com", role: "responder" });
    await seedUser(h, { name: "Sue Stake", email: "sue@org.com", role: "stakeholder", status: "invited", subject: null });
    expect((await c.get("/api/users?q=zed")).body.items.map((u: any) => u.email)).toEqual(["zed@org.com"]);
    expect((await c.get("/api/users?role=stakeholder")).body.total).toBe(1);
    expect((await c.get("/api/users?status=invited")).body.items[0].email).toBe("sue@org.com");
    expect((await c.get("/api/users?pageSize=500")).status).toBe(400);
  });

  it("serves the audit log filtered by user email", async () => {
    const h = harness();
    const { c } = await admin(h);
    await c.post("/api/users", { email: "aud@org.com", role: "responder" });
    const res = await c.get("/api/users/audit?email=aud@org.com");
    expect(res.body.items.map((e: any) => e.type)).toEqual(["invited"]);
  });

  it("lookup returns only id, displayName, email and excludes deactivated by default", async () => {
    const h = harness();
    const { c } = await admin(h);
    await seedUser(h, { name: "Gone Person", status: "deactivated" });
    await seedUser(h, { name: "Here Person" });
    const res = await c.get("/api/users/lookup?q=person");
    expect(res.body.items).toHaveLength(1);
    expect(Object.keys(res.body.items[0]).sort()).toEqual(["displayName", "email", "id"]);
    expect((await c.get("/api/users/lookup?q=person&activeOnly=false")).body.items).toHaveLength(2);
  });
});

// TC-32
describe("events", () => {
  it("emits one event per change type and a failing consumer never affects the change", async () => {
    const h = harness();
    const { a, c } = await admin(h);
    const r = await seedUser(h, { role: "responder" });
    await c.post("/api/users", { email: "e@org.com", role: "responder" });
    const u1 = await c.patch(`/api/users/${r.id}`, { version: r.version, role: "stakeholder" });
    const u2 = await c.patch(`/api/users/${r.id}`, { version: u1.body.version, status: "deactivated" });
    await c.patch(`/api/users/${r.id}`, { version: u2.body.version, status: "active" });
    expect(h.store.outboxRows.map((o) => o.eventType)).toEqual(["user.invited", "user.role_changed", "user.deactivated", "user.reactivated"]);
    const evt = h.store.outboxRows[1]!.payload as any;
    expect(evt).toMatchObject({ type: "user.role_changed", userId: r.id, actorId: a.id });
    expect(evt.eventId).toBeTruthy();

    const fail = await deliverPending(h.store, async () => { throw new Error("consumer down"); }, () => new Date(h.now.t));
    expect(fail).toEqual({ claimed: 4, delivered: 0 });
    expect(h.store.outboxRows.every((o) => o.attempts === 1 && !o.deliveredAt)).toBe(true);
    const ok = await deliverPending(h.store, async () => undefined, () => new Date(h.now.t));
    expect(ok.delivered).toBe(4);
    expect((await deliverPending(h.store, async () => undefined)).claimed).toBe(0);
  });
});

// TC-26 completeness
describe("audit completeness", () => {
  it("writes one row for each auth/admin event type", async () => {
    const h = harness();
    const { c } = await admin(h);
    const r = await seedUser(h, { role: "responder" });
    const u1 = await c.patch(`/api/users/${r.id}`, { version: r.version, role: "stakeholder" });
    const u2 = await c.patch(`/api/users/${r.id}`, { version: u1.body.version, status: "deactivated" });
    await c.patch(`/api/users/${r.id}`, { version: u2.body.version, status: "active" });
    await c.post("/api/users", { email: "n@org.com", role: "responder" });
    await c.post("/api/auth/logout");
    await request(h.app).get("/api/auth/callback?state=bad");
    const types = new Set(h.store.auditRows.map((e) => e.type));
    for (const t of ["login_success", "login_error", "logout", "invited", "role_changed", "deactivated", "reactivated"]) expect(types.has(t as any), t).toBe(true);
    expect(h.store.auditRows.every((e) => e.at instanceof Date)).toBe(true);
  });
});

void inviteUser;
