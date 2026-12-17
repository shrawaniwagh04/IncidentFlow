import { randomUUID } from "node:crypto";
import knex, { type Knex } from "knex";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedIncidents } from "../../src/modules/incident-visibility/seed.js";
import { KnexVisibilityStore } from "../../src/modules/incident-visibility/store.knex.js";
import type { ListFilter } from "../../src/modules/incident-visibility/types.js";

// Needs a real PostgreSQL: set TEST_DATABASE_URL to an EMPTY, disposable database. Skipped otherwise.
const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
const POOL = Number(process.env.TEST_DB_POOL_MAX ?? 10);

const base: ListFilter = { includeArchived: false, sort: { field: "declared_at", desc: true }, page: 1, pageSize: 100 };

d("incident-visibility on PostgreSQL (TC-1..12, 14, 33; seed T-6)", () => {
  let db: Knex;
  let store: KnexVisibilityStore;
  let serviceIds: number[];
  let users: string[];
  const now = new Date();

  beforeAll(async () => {
    db = knex({ client: "pg", connection: url, pool: { min: 1, max: POOL }, migrations: { directory: "./migrations", extension: "ts" } });
    await db.migrate.rollback(undefined, true);
    await db.migrate.latest();
    users = [];
    for (const n of ["ada", "ivy", "omar"]) {
      const id = randomUUID();
      await db("user").insert({ id, email: `${n}-${id}@x.com`, display_name: n, role: "responder", status: "active", created_at: now, updated_at: now });
      users.push(id);
    }
    ({ serviceIds } = await seedIncidents(db, { userIds: users, now }));
    store = new KnexVisibilityStore(db);
  }, 120_000);
  afterAll(async () => { await db?.destroy(); });

  it("T-6 the seed creates 200 incidents over 5 services, 4 severities, mixed statuses and one archived", async () => {
    const [{ n }] = await db("incident").count({ n: "*" });
    expect(Number(n)).toBe(200);
    expect(serviceIds).toHaveLength(5);
    expect((await db("incident").distinct("severity")).length).toBe(4);
    expect((await db("incident").distinct("status")).length).toBe(5);
    expect(Number((await db("incident").whereNotNull("archived_at").count({ n: "*" }))[0]!.n)).toBe(1);
  });

  it("TC-1/2 dashboard is ordered severity then oldest declared, and has no resolved or archived rows", async () => {
    const { active, counts } = await store.dashboard(new Date(now.getTime() - 7 * 86_400_000), 20);
    expect(active.every((r) => r.status !== "resolved" && !r.archivedAt)).toBe(true);
    const keys = active.map((r) => `${r.severity}|${r.declaredAt.toISOString()}`);
    expect(keys).toEqual([...keys].sort());
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(active.length);
  });

  it("TC-4 recent resolved is bounded by window and cap, newest first", async () => {
    const since = new Date(now.getTime() - 7 * 86_400_000);
    const { resolvedRecent } = await store.dashboard(since, 20);
    expect(resolvedRecent.length).toBeLessThanOrEqual(20);
    expect(resolvedRecent.every((r) => r.status === "resolved" && r.resolvedAt! >= since)).toBe(true);
    const t = resolvedRecent.map((r) => r.resolvedAt!.getTime());
    expect(t).toEqual([...t].sort((a, b) => b - a));
    expect((await store.dashboard(since, 3)).resolvedRecent.length).toBeLessThanOrEqual(3);
  });

  it("TC-5/6 filters: AND across fields, OR within a field, archived hidden then included", async () => {
    const all = await store.list({ ...base });
    expect(all.total).toBe(199);
    expect((await store.list({ ...base, includeArchived: true })).total).toBe(200);
    const r = await store.list({ ...base, status: ["investigating", "mitigating"], severity: ["SEV1"], serviceIds: [serviceIds[0]!, serviceIds[1]!] });
    expect(r.rows.length).toBeGreaterThan(0);
    expect(r.rows.every((x) => ["investigating", "mitigating"].includes(x.status) && x.severity === "SEV1")).toBe(true);
    const svc = await store.servicesFor(r.rows.map((x) => x.id));
    expect(r.rows.every((x) => svc.get(x.id)!.some((s) => [serviceIds[0], serviceIds[1]].includes(s.id)))).toBe(true);
    expect((await store.list({ ...base, commanderId: users[1] })).rows.every((x) => x.commanderId === users[1])).toBe(true);
  });

  it("TC-8/9/11 search: id exact first, partial case-insensitive text, wildcards are literal", async () => {
    const one = await store.list({ ...base, q: "INC-5" });
    expect(one.rows.some((r) => r.publicId === "INC-5")).toBe(true);
    const byNumber = await store.list({ ...base, q: String((await db("incident").min({ m: "id" }))[0]!.m) });
    expect(byNumber.rows[0]!.publicId).toMatch(/^INC-\d+$/);
    const lower = await store.list({ ...base, q: "timeout" });
    const upper = await store.list({ ...base, q: "TIMEOUT" });
    expect(lower.total).toBeGreaterThan(0);
    expect(upper.total).toBe(lower.total);
    expect((await store.list({ ...base, q: "%" })).total).toBe(0);
    expect((await store.list({ ...base, q: "_" })).total).toBe(0);
    expect((await store.list({ ...base, q: "'; DROP TABLE incident; --" })).total).toBe(0);
    expect(Number((await db("incident").count({ n: "*" }))[0]!.n)).toBe(200);
  });

  it("TC-12 pagination covers everything once; sort by severity and status", async () => {
    const seen = new Set<number>();
    for (let page = 1; page <= 8; page++) for (const r of (await store.list({ ...base, page, pageSize: 25 })).rows) seen.add(r.id);
    expect(seen.size).toBe(199);
    const sev = (await store.list({ ...base, sort: { field: "severity", desc: false } })).rows.map((r) => r.severity);
    expect(sev).toEqual([...sev].sort());
    const rank = { investigating: 1, identified: 2, mitigating: 3, monitoring: 4, resolved: 5 } as const;
    const st = (await store.list({ ...base, sort: { field: "status", desc: true } })).rows.map((r) => rank[r.status]);
    expect(st).toEqual([...st].sort((a, b) => b - a));
  });

  it("TC-33 the dashboard and list queries can use the module's indexes (planner, seqscan discouraged)", async () => {
    const plan = async (sql: string, bindings: unknown[] = []) => {
      const out = await db.transaction(async (trx) => {
        await trx.raw("SET LOCAL enable_seqscan = off");
        return (await trx.raw(`EXPLAIN ${sql}`, bindings as never)) as { rows: { "QUERY PLAN": string }[] };
      });
      return out.rows.map((r) => r["QUERY PLAN"]).join("\n");
    };
    expect(await plan("SELECT id FROM incident WHERE archived_at IS NULL AND status <> 'resolved' ORDER BY severity, declared_at")).toMatch(/Index/);
    expect(await plan("SELECT id FROM incident WHERE commander_id = ? AND status = 'mitigating'", [users[0]])).toMatch(/Index/);
    expect(await plan("SELECT incident_id FROM incident_service WHERE service_id = ?", [serviceIds[0]])).toMatch(/Index/);
    expect(await plan("SELECT id FROM incident WHERE public_id = 'INC-5'")).toMatch(/Index/);
  });
});
