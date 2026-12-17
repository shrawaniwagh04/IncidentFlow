import { randomUUID } from "node:crypto";
import knex, { type Knex } from "knex";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { KnexStore as LifecycleStore } from "../../src/modules/incident-lifecycle/store.knex.js";
import { createConsumer } from "../../src/modules/incident-timeline/consumer.js";
import { Metrics } from "../../src/modules/incident-timeline/metrics.js";
import * as svc from "../../src/modules/incident-timeline/service.js";
import { KnexStore } from "../../src/modules/incident-timeline/store.knex.js";
import { event } from "./helpers.js";

// Needs a real PostgreSQL: set TEST_DATABASE_URL to an EMPTY, disposable database. Skipped otherwise.
const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
const POOL = Number(process.env.TEST_DB_POOL_MAX ?? 10);

d("incident-timeline on PostgreSQL (TC-2, 5, 8, 26, 36)", () => {
  let db: Knex;
  let store: KnexStore;
  let deps: svc.Deps;
  let incidentId: number;
  const actor = { id: randomUUID(), email: "ivy@x.com", displayName: "Ivy", role: "responder" as const, status: "active" as const };

  beforeAll(async () => {
    db = knex({ client: "pg", connection: url, pool: { min: 1, max: POOL }, migrations: { directory: "./migrations", extension: "ts" } });
    await db.migrate.rollback(undefined, true);
    await db.migrate.latest();
    store = new KnexStore(db);
  }, 60_000);
  afterAll(async () => { await db?.destroy(); });

  beforeEach(async () => {
    // CASCADE from incident also clears the timeline tables. Users, severities and services are left alone (other tables point at them).
    await db.raw("TRUNCATE incident_outbox, incident_change, incident_service, incident RESTART IDENTITY CASCADE");
    await db("user").insert({ id: actor.id, email: actor.email, display_name: "Ivy", role: "responder", status: "active", created_at: new Date(), updated_at: new Date() }).onConflict("id").ignore();
    const lc = new LifecycleStore(db);
    const svcRow = await lc.insertService(`Payments-${randomUUID()}`, new Date());
    const inc = await lc.insertIncident({
      title: "T", description: "", severity: "SEV2", status: "investigating", commanderId: actor.id, declaredBy: actor.id, declaredAt: new Date(Date.now() - 3_600_000),
    }, [svcRow.id], new Date());
    incidentId = inc.id;
    deps = { store, incidents: lc, users: { getMany: async () => [{ id: actor.id, displayName: "Ivy" }] }, clock: () => new Date(), log: () => undefined, metrics: new Metrics() };
  });

  it("TC-2: UPDATE and DELETE on timeline_entry and status_update are denied by the database", async () => {
    await svc.addNote(deps, actor, `INC-${incidentId}`, { body: "n" });
    await svc.postUpdate(deps, actor, `INC-${incidentId}`, "m");
    for (const sql of [
      "UPDATE timeline_entry SET body = 'x'", "DELETE FROM timeline_entry",
      "UPDATE status_update SET message = 'x'", "DELETE FROM status_update",
      "UPDATE timeline_dead_letter SET error = 'x'", "DELETE FROM timeline_dead_letter",
    ]) {
      if (sql.includes("dead_letter")) await store.insertDeadLetter({ at: new Date(), event: { a: 1 }, error: "e" });
      await expect(db.raw(sql), sql).rejects.toThrow(/append-only/);
    }
  });

  it("constraints: correction needs a same-incident target; notes need an actor", async () => {
    const note = await svc.addNote(deps, actor, `INC-${incidentId}`, { body: "n" });
    const base = { eventType: null, occurredAt: new Date(), recordedAt: new Date(), body: "b", payload: null, sourceEventId: null };
    await expect(store.insertEntry({ ...base, id: randomUUID(), incidentId, kind: "correction", actorId: actor.id, correctsEntryId: null })).rejects.toThrow();
    await expect(store.insertEntry({ ...base, id: randomUUID(), incidentId, kind: "note", actorId: null, correctsEntryId: null })).rejects.toThrow();
    const lc = new LifecycleStore(db);
    const s2 = await lc.insertService(`S2-${randomUUID()}`, new Date());
    const other = await lc.insertIncident({ title: "O", description: "", severity: "SEV3", status: "investigating", commanderId: actor.id, declaredBy: actor.id, declaredAt: new Date() }, [s2.id], new Date());
    await expect(store.insertEntry({ ...base, id: randomUUID(), incidentId: other.id, kind: "correction", actorId: actor.id, correctsEntryId: note.id })).rejects.toThrow();
  });

  it("TC-5/8: duplicate event ids are ignored by the unique source_event_id", async () => {
    const consume = createConsumer({ store, incidents: new LifecycleStore(db), clock: () => new Date(), log: () => undefined, metrics: new Metrics() });
    const ev = event(incidentId, { actorId: actor.id });
    await consume(ev); await consume(ev);
    expect(Number((await db("timeline_entry").count({ n: "*" }).first())!.n)).toBe(1);
  });

  it("TC-26: update + entry + outbox row commit together or not at all", async () => {
    const real = store.insertOutbox.bind(store);
    const tx = store.transaction.bind(store);
    store.transaction = (async (fn: any) => tx(async (t: any) => { t.insertOutbox = async () => { throw new Error("boom"); }; return fn(t); })) as never;
    await expect(svc.postUpdate(deps, actor, `INC-${incidentId}`, "doomed")).rejects.toThrow("boom");
    store.transaction = tx as never; void real;
    for (const t of ["timeline_entry", "status_update", "timeline_outbox"]) expect(Number((await db(t).count({ n: "*" }).first())!.n), t).toBe(0);
    await svc.postUpdate(deps, actor, `INC-${incidentId}`, "fine");
    for (const t of ["timeline_entry", "status_update", "timeline_outbox"]) expect(Number((await db(t).count({ n: "*" }).first())!.n), t).toBe(1);
  });

  it("TC-36 (smoke): 2 000 entries page through in (occurred_at, seq) order", async () => {
    const rows = Array.from({ length: 2000 }, (_, i) => ({
      id: randomUUID(), incident_id: incidentId, kind: "note", actor_id: actor.id, occurred_at: new Date(Date.now() - (i % 50) * 1000),
      recorded_at: new Date(), body: `n${i}`,
    }));
    for (let i = 0; i < rows.length; i += 500) await db("timeline_entry").insert(rows.slice(i, i + 500));
    const t0 = performance.now();
    let cursor: string | undefined, count = 0, prev = -Infinity;
    do {
      const p = await svc.listTimeline(deps, `INC-${incidentId}`, { since: 0, limit: 200, cursor });
      for (const i of p.items) { const t = Date.parse(i.occurredAt); expect(t).toBeGreaterThanOrEqual(prev); prev = t; }
      count += p.items.length; cursor = p.nextCursor ?? undefined;
    } while (cursor);
    expect(count).toBe(2000);
    expect(performance.now() - t0).toBeLessThan(10_000);
  });
});
