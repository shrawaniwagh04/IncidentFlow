import request from "supertest";
import { harness, seedUser, type Harness } from "../access-control/helpers.js";
import type { Api } from "../incident-lifecycle/helpers.js";
import { registerIncidentLifecycle } from "../../src/modules/incident-lifecycle/index.js";
import { MemoryStore as LifecycleMemoryStore } from "../../src/modules/incident-lifecycle/store.memory.js";
import type { Deps as LifecycleDeps } from "../../src/modules/incident-lifecycle/service.js";
import { registerIncidentRoles } from "../../src/modules/incident-roles/index.js";
import type { Deps as RolesDeps } from "../../src/modules/incident-roles/service.js";
import { MemoryRolesStore } from "../../src/modules/incident-roles/store.memory.js";
import type { RolesStore } from "../../src/modules/incident-roles/store.js";
import type { Role, User } from "../../src/modules/access-control/types.js";

export interface RH extends Harness {
  ls: LifecycleMemoryStore;
  rs: MemoryRolesStore;
  deps: RolesDeps;
  lifecycle: LifecycleDeps;
  users: { admin: User; ic: User; declarer: User; a: User; b: User; stakeholder: User; gone: User };
  services: { payments: number };
  as: (u: User) => Api;
}

/** Access-control + lifecycle + roles, all in memory, identified by the dev header `x-dev-user`. `wrapStore` lets a test inject failures. */
export async function rolesHarness(wrapStore?: (s: MemoryRolesStore) => RolesStore): Promise<RH> {
  const ls = new LifecycleMemoryStore();
  const rs = new MemoryRolesStore(ls);
  let deps!: RolesDeps;
  let lifecycle!: LifecycleDeps;
  const h = harness({
    extra: (app) => {
      const log = (e: string, f: object) => h.logs.push(JSON.stringify({ e, f }));
      const clock = () => new Date(h.now.t);
      lifecycle = registerIncidentLifecycle(app, { store: ls, log, clock });
      deps = registerIncidentRoles(app, { store: wrapStore ? wrapStore(rs) : rs, log, clock });
    },
  });
  h.rt.config.devIdentityStub = true;
  const mk = (role: Role, name: string, status: "active" | "deactivated" = "active") =>
    seedUser(h, { role, name, status, email: `${name.toLowerCase()}@org.com` });
  const users = {
    admin: await mk("admin", "Ada"), ic: await mk("responder", "Ivy"), declarer: await mk("responder", "Omar"),
    a: await mk("responder", "Dana"), b: await mk("responder", "Bo"), stakeholder: await mk("stakeholder", "Sam"),
    gone: await mk("responder", "Gus", "deactivated"),
  };
  const payments = await ls.insertService("Payments", new Date(h.now.t));
  const as = (u: User): Api => {
    const wrap = (t: request.Test) => t.set("x-dev-user", u.email);
    return {
      get: (p) => wrap(request(h.app).get(p)),
      post: (p, b = {}) => wrap(request(h.app).post(p)).send(b),
      patch: (p, b) => wrap(request(h.app).patch(p)).send(b),
      put: (p, b) => wrap(request(h.app).put(p)).send(b),
      delete: (p) => wrap(request(h.app).delete(p)),
    };
  };
  return { ...h, ls, rs, deps, lifecycle, users, services: { payments: payments.id }, as };
}

/** Declares an incident as `declarer` with `ic` as Incident Commander. Returns its public id and numeric id. */
export async function declare(h: RH, over: object = {}) {
  const res = await h.as(h.users.declarer).post("/api/incidents", {
    title: "Checkout failing", severity: "SEV2", serviceIds: [h.services.payments], commanderId: h.users.ic.id, ...over,
  });
  if (res.status !== 201) throw new Error(`declare failed ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { publicId: string; id: number; version: number };
}

export const handoff = (h: RH, who: User, publicId: string, to: User, expected: User, extra: object = {}) =>
  h.as(who).put(`/api/incidents/${publicId}/commander`, { toUserId: to.id, expectedCommanderId: expected.id, ...extra });
