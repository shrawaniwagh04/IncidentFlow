import knex, { type Knex } from "knex";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { harness } from "./helpers.js";
import { KnexStore } from "../../src/modules/access-control/store.knex.js";
import { DuplicateEmailError } from "../../src/modules/access-control/store.js";
import { updateUser } from "../../src/modules/access-control/userService.js";
import { writeAudit } from "../../src/modules/access-control/audit.js";

// Needs a real PostgreSQL: set TEST_DATABASE_URL to an EMPTY, disposable database. Skipped otherwise.
const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

d("KnexStore on PostgreSQL (T-2, T-3; TC-16, TC-27)", () => {
  let db: Knex;
  let store: KnexStore;
  beforeAll(async () => {
    db = knex({ client: "pg", connection: url, migrations: { directory: "./migrations", extension: "ts" } });
    await db.migrate.rollback(undefined, true);
    await db.migrate.latest();
    store = new KnexStore(db);
  });
  afterAll(async () => { await db?.destroy(); });
  beforeEach(async () => {
    await db.raw('TRUNCATE session, access_control_outbox, service_principal, "user" CASCADE');
  });

  const mk = (email: string, role: "admin" | "responder" = "responder", status: "active" | "invited" = "active") =>
    store.insertUser({
      id: randomUUID(), email, displayName: email, role, status, idpSubject: status === "active" ? `s-${email}` : null,
      invitedBy: null, createdAt: new Date(), lastLoginAt: null, inviteEmailStatus: null,
    });

  it("enforces case-insensitive unique email", async () => {
    await mk("a@x.com");
    await expect(mk("A@X.com")).rejects.toBeInstanceOf(DuplicateEmailError);
  });

  it("updates with optimistic locking and only bumps version for role/status", async () => {
    const u = await mk("a@x.com");
    expect((await store.updateUser(u.id, { lastLoginAt: new Date() }, new Date(), 1))!.version).toBe(1);
    expect((await store.updateUser(u.id, { role: "admin" }, new Date(), 1))!.version).toBe(2);
    expect(await store.updateUser(u.id, { role: "responder" }, new Date(), 1)).toBeNull();
  });

  // TC-27
  it("rejects UPDATE and DELETE on auth_audit", async () => {
    await writeAudit(store, new Date(), { type: "logout", subjectEmail: "a@x.com" });
    await expect(db("auth_audit").update({ detail: "x" })).rejects.toThrow(/not allowed/);
    await expect(db("auth_audit").delete()).rejects.toThrow(/not allowed/);
  });

  it("rejects DELETE on user", async () => {
    const u = await mk("a@x.com");
    await expect(db("user").where({ id: u.id }).delete()).rejects.toThrow(/not allowed/);
  });

  // TC-16: real concurrency, row locks
  it("keeps at least one Admin when two Admins are demoted concurrently", async () => {
    const a1 = await mk("a1@x.com", "admin");
    const a2 = await mk("a2@x.com", "admin");
    const h = harness();
    const rt = { ...h.rt, store };
    const results = await Promise.allSettled([
      updateUser(rt, a1, a1.id, { version: 1, role: "responder" }),
      updateUser(rt, a2, a2.id, { version: 1, role: "responder" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await store.lockActiveAdmins()).length).toBe(1);
  });
});
