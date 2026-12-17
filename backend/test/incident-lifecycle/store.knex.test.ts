import { randomUUID } from "node:crypto";
import knex, { type Knex } from "knex";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { deliverPending } from "../../src/modules/incident-lifecycle/outbox.js";
import * as svc from "../../src/modules/incident-lifecycle/service.js";
import { Metrics } from "../../src/modules/incident-lifecycle/metrics.js";
import { StaleVersionError } from "../../src/modules/incident-lifecycle/errors.js";
import { KnexStore } from "../../src/modules/incident-lifecycle/store.knex.js";
import { DuplicateServiceError } from "../../src/modules/incident-lifecycle/store.js";
import type { CurrentUser } from "../../src/modules/access-control/index.js";

// Needs a real PostgreSQL: set TEST_DATABASE_URL to an EMPTY, disposable database. Skipped otherwise.
const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
// TEST_DB_POOL_MAX=1 serialises everything on one connection (for single-session stand-ins such as PGlite).
// Real concurrency (TC-6, TC-22) and the two-connection SKIP LOCKED check then degrade to sequential runs.
const POOL = Number(process.env.TEST_DB_POOL_MAX ?? 10);

d("incident-lifecycle on PostgreSQL (TC-6, 24, 27, 31, 32)", () => {
  let db: Knex;
  let store: KnexStore;
  let deps: svc.Deps;
  let users: Record<"admin" | "ic" | "other", CurrentUser>;
  let paymentsId: number;

  beforeAll(async () => {
    db = knex({ client: "pg", connection: url, pool: { min: 1, max: POOL }, migrations: { directory: "./migrations", extension: "ts" } });
    await db.migrate.rollback(undefined, true);
    await db.migrate.latest();
    store = new KnexStore(db);
  }, 60_000);
  afterAll(async () => { await db?.destroy(); });

  const mkUser = async (role: CurrentUser["role"], name: string): Promise<CurrentUser> => {
    const id = randomUUID();
    await db("user").insert({ id, email: `${name}-${id}@x.com`, display_name: name, role, status: "active", created_at: new Date(), updated_at: new Date() });
    return { id, email: `${name}@x.com`, displayName: name, role, status: "active" };
  };

  beforeEach(async () => {
    await db.raw("DELETE FROM incident_outbox");
    await db.raw("ALTER TABLE incident DISABLE TRIGGER incident_no_delete; ALTER TABLE incident_change DISABLE TRIGGER incident_change_append_only");
    await db.raw("DELETE FROM incident_change; DELETE FROM incident_service; DELETE FROM incident; DELETE FROM service");
    await db.raw("ALTER TABLE incident ENABLE TRIGGER incident_no_delete; ALTER TABLE incident_change ENABLE TRIGGER incident_change_append_only");
    users = { admin: await mkUser("admin", "ada"), ic: await mkUser("responder", "ivy"), other: await mkUser("responder", "omar") };
    paymentsId = (await store.insertService("Payments", new Date())).id;
    const all = Object.values(users);
    deps = {
      store, clock: () => new Date(), log: () => undefined, metrics: new Metrics(),
      users: { get: async (id) => all.find((u) => u.id === id) ?? null, getMany: async (ids) => all.filter((u) => ids.includes(u.id)) },
    };
  });

  const declare = () => svc.declare(deps, users.other, {
    title: "T", description: "", severity: "SEV2", serviceIds: [paymentsId], commanderId: users.ic.id,
  });

  it("seeds SEV1-4 and enforces case-insensitive unique service names", async () => {
    expect((await store.listSeverities()).map((s) => s.key)).toEqual(["SEV1", "SEV2", "SEV3", "SEV4"]);
    await expect(store.insertService("PAYMENTS", new Date())).rejects.toBeInstanceOf(DuplicateServiceError);
  });

  it("TC-6 20 parallel declares get 20 distinct INC ids", async () => {
    const all = await Promise.all(Array.from({ length: 20 }, declare));
    expect(new Set(all.map((i) => i.publicId)).size).toBe(20);
    expect(all.every((i) => /^INC-\d+$/.test(i.publicId))).toBe(true);
  });

  it("TC-22 optimistic lock under real concurrency: one winner, one StaleVersionError", async () => {
    const inc = await declare();
    const r = await Promise.allSettled([
      svc.changeSeverity(deps, users.ic, inc.publicId, { version: inc.version, severity: "SEV1" }),
      svc.changeSeverity(deps, users.admin, inc.publicId, { version: inc.version, severity: "SEV3" }),
    ]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const lost = r.find((x) => x.status === "rejected") as PromiseRejectedResult;
    expect(lost.reason).toBeInstanceOf(StaleVersionError);
  });

  it("TC-24 incident_change is append-only for the app: UPDATE and DELETE are refused by the DB", async () => {
    await declare();
    await store.insertCatalogAudit({ id: randomUUID(), at: new Date(), actorId: users.admin.id, subject: "service", subjectId: "1", action: "x", before: null, after: null });
    await expect(db("incident_change").update({ reason: "x" })).rejects.toThrow(/append-only/);
    await expect(db("incident_change").delete()).rejects.toThrow(/append-only/);
    await expect(db("catalog_audit").delete()).rejects.toThrow(/append-only/);
    expect((await db("incident_change")).length).toBe(1);
  });

  it("TC-27 incidents cannot be deleted in SQL; resolved-needs-summary is a DB constraint", async () => {
    const inc = await declare();
    await expect(db("incident").where({ id: inc.id }).delete()).rejects.toThrow(/append-only/);
    await expect(db("incident").where({ id: inc.id }).update({ status: "resolved" })).rejects.toThrow(/incident_resolved_has_summary/);
  });

  it("TC-31 failure after the change insert rolls back incident, change and outbox together", async () => {
    const inc = await declare();
    const before = { c: (await db("incident_change")).length, o: (await db("incident_outbox")).length };
    // The outbox insert fails INSIDE the transaction (every tx-scoped store the service gets is a FailingStore).
    class FailingStore extends KnexStore {
      override transaction<T>(fn: (tx: import("../../src/modules/incident-lifecycle/store.js").Store) => Promise<T>): Promise<T> {
        return super.transaction((tx) => fn(Object.assign(tx, { insertOutbox: async () => { throw new Error("boom"); } })));
      }
    }
    const failing = new FailingStore(db);
    await expect(svc.changeSeverity({ ...deps, store: failing }, users.ic, inc.publicId, { version: inc.version, severity: "SEV1" })).rejects.toThrow("boom");
    expect({ c: (await db("incident_change")).length, o: (await db("incident_outbox")).length }).toEqual(before);
    expect((await store.getIncidentById(inc.id))!.severity).toBe("SEV2");
  });

  it("TC-32 claimOutbox returns only each incident's earliest undelivered row, and SKIP LOCKED excludes rows held by another worker", async () => {
    const a = await declare();
    await svc.changeSeverity(deps, users.ic, a.publicId, { version: a.version, severity: "SEV1" });
    const now = new Date(Date.now() + 1000);
    const first = await store.transaction((tx) => tx.claimOutbox(10, now));
    expect(first).toHaveLength(1);
    expect(first[0]!.eventType).toBe("incident.declared");

    if (POOL > 1) {
      await store.transaction(async (tx) => {
        await tx.claimOutbox(10, now); // holds the lock on the head row
        expect(await store.claimOutbox(10, now)).toHaveLength(0); // second connection skips the locked row
      });
    }

    const seen: string[] = [];
    await deliverPending(store, async (e) => { seen.push(e.type); }, () => now);
    await deliverPending(store, async (e) => { seen.push(e.type); }, () => now);
    expect(seen).toEqual(["incident.declared", "incident.severity_changed"]);
    expect((await store.outboxStats(now)).pending).toBe(0);
  });
});
