import { randomUUID } from "node:crypto";
import knex, { type Knex } from "knex";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { KnexStore as LifecycleStore } from "../../src/modules/incident-lifecycle/store.knex.js";
import { addResponder, changeCommander } from "../../src/modules/incident-roles/service.js";
import type { Deps } from "../../src/modules/incident-roles/service.js";
import { RolesMetrics } from "../../src/modules/incident-roles/metrics.js";
import { KnexRolesStore } from "../../src/modules/incident-roles/store.knex.js";
import type { CurrentUser } from "../../src/modules/access-control/index.js";

// Needs a real PostgreSQL: set TEST_DATABASE_URL to an EMPTY, disposable database. Skipped otherwise.
const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
const POOL = Number(process.env.TEST_DB_POOL_MAX ?? 10);

d("incident-roles on PostgreSQL (TC-20, 22, 28)", () => {
  let db: Knex;
  let deps: Deps;
  let users: Record<"admin" | "ic" | "a" | "b", CurrentUser>;
  let inc: { id: number; publicId: string };

  beforeAll(async () => {
    db = knex({ client: "pg", connection: url, pool: { min: 1, max: POOL }, migrations: { directory: "./migrations", extension: "ts" } });
    await db.migrate.rollback(undefined, true);
    await db.migrate.latest();
  }, 60_000);
  afterAll(async () => { await db?.destroy(); });

  const mkUser = async (role: CurrentUser["role"], name: string): Promise<CurrentUser> => {
    const id = randomUUID();
    await db("user").insert({ id, email: `${name}-${id}@x.com`, display_name: name, role, status: "active", created_at: new Date(), updated_at: new Date() });
    return { id, email: `${name}@x.com`, displayName: name, role, status: "active" };
  };

  beforeEach(async () => {
    users = { admin: await mkUser("admin", "ada"), ic: await mkUser("responder", "ivy"), a: await mkUser("responder", "dana"), b: await mkUser("responder", "bo") };
    const all = Object.values(users);
    deps = {
      store: new KnexRolesStore(db), clock: () => new Date(), log: () => undefined, metrics: new RolesMetrics(),
      users: { get: async (id) => all.find((u) => u.id === id) ?? null, getMany: async (ids) => all.filter((u) => ids.includes(u.id)) },
    };
    const ls = new LifecycleStore(db);
    const svc = await ls.insertService(`S-${randomUUID()}`, new Date());
    const row = await ls.insertIncident({
      title: "t", description: "", severity: "SEV3", status: "investigating", commanderId: users.ic.id, declaredBy: users.admin.id, declaredAt: new Date(),
    }, [svc.id], new Date());
    inc = { id: row.id, publicId: row.publicId };
  });

  it("handoff is atomic and writes the role_change and outbox rows; version is untouched", async () => {
    await changeCommander(deps, users.admin, inc.publicId, { toUserId: users.a.id, expectedCommanderId: users.ic.id, note: "n" });
    const row = await db("incident").where({ id: inc.id }).first();
    expect(row.commander_id).toBe(users.a.id);
    expect(row.version).toBe(1);
    expect(await db("role_change").where({ incident_id: inc.id }).count({ n: "*" }).first()).toMatchObject({ n: "1" });
    expect(await db("incident_outbox").where({ incident_id: inc.id, event_type: "incident.commander_changed" }).count({ n: "*" }).first()).toMatchObject({ n: "1" });
    expect((await db("incident_responder").where({ incident_id: inc.id }).whereNull("removed_at")).map((r) => r.user_id)).toEqual([users.ic.id]);
  });

  it("TC-22 simultaneous handoffs: exactly one wins (serialises on the row lock)", async () => {
    const run = (to: CurrentUser) => changeCommander(deps, users.admin, inc.publicId, { toUserId: to.id, expectedCommanderId: users.ic.id, note: null }).then(() => "ok", (e) => e.constructor.name);
    const out = await Promise.all([run(users.a), run(users.b)]);
    expect(out.sort()).toEqual(["CommanderConflictError", "ok"]);
  });

  it("TC-28 role_change cannot be updated or deleted, even by the table owner", async () => {
    await changeCommander(deps, users.admin, inc.publicId, { toUserId: users.a.id, expectedCommanderId: users.ic.id, note: null });
    await expect(db.raw("UPDATE role_change SET note = 'x'")).rejects.toThrow(/append-only/);
    await expect(db.raw("DELETE FROM role_change")).rejects.toThrow(/append-only/);
  });

  it("the unique partial index allows re-adding a removed responder but not two active rows", async () => {
    await addResponder(deps, users.ic, inc.publicId, { userId: users.a.id, label: null });
    await expect(addResponder(deps, users.ic, inc.publicId, { userId: users.a.id, label: null })).rejects.toMatchObject({ status: 409 });
    await db("incident_responder").where({ incident_id: inc.id }).update({ removed_by: users.ic.id, removed_at: new Date() });
    await addResponder(deps, users.ic, inc.publicId, { userId: users.a.id, label: "Ops" });
  });
});
