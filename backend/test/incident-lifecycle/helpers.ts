import request from "supertest";
import { harness, seedUser, type Harness } from "../access-control/helpers.js";
import { registerIncidentLifecycle } from "../../src/modules/incident-lifecycle/index.js";
import type { Deps } from "../../src/modules/incident-lifecycle/service.js";
import { MemoryStore } from "../../src/modules/incident-lifecycle/store.memory.js";
import type { Role, User } from "../../src/modules/access-control/types.js";

export interface LH extends Harness {
  ls: MemoryStore;
  deps: Deps;
  users: { admin: User; ic: User; other: User; stakeholder: User; third: User };
  services: { payments: number; search: number; legacy: number };
  as: (u: User) => Api;
}

export interface Api {
  get: (p: string) => request.Test;
  post: (p: string, b?: object) => request.Test;
  patch: (p: string, b: object) => request.Test;
  put: (p: string, b: object) => request.Test;
  delete: (p: string) => request.Test;
}

/** Access-control harness (memory) + lifecycle (memory), identified by the dev header `x-dev-user` (the identity stub). */
export async function lifecycleHarness(): Promise<LH> {
  const ls = new MemoryStore();
  let deps!: Deps;
  const h = harness({ extra: (app) => { deps = registerIncidentLifecycle(app, { store: ls, log: (e, f) => h.logs.push(JSON.stringify({ e, f })), clock: () => new Date(h.now.t) }); } });
  h.rt.config.devIdentityStub = true;
  const mk = (role: Role, name: string) => seedUser(h, { role, name, email: `${name.toLowerCase()}@org.com` });
  const users = {
    admin: await mk("admin", "Ada"), ic: await mk("responder", "Ivy"), other: await mk("responder", "Omar"),
    stakeholder: await mk("stakeholder", "Sam"), third: await mk("responder", "Tess"),
  };
  const payments = await ls.insertService("Payments", new Date(h.now.t));
  const search = await ls.insertService("Search", new Date(h.now.t));
  const legacy = await ls.insertService("Legacy API", new Date(h.now.t));
  await ls.updateService(legacy.id, { active: false });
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
  return { ...h, ls, deps, users, services: { payments: payments.id, search: search.id, legacy: legacy.id }, as };
}

export const validDeclare = (h: LH, over: object = {}) => ({
  title: "Checkout failing", description: "5xx on /pay", severity: "SEV2", serviceIds: [h.services.payments],
  commanderId: h.users.ic.id, ...over,
});

/** Declares an incident as `other` (a Responder) with `ic` as Incident Commander. */
export async function declared(h: LH, over: object = {}) {
  const res = await h.as(h.users.other).post("/api/incidents", validDeclare(h, over));
  if (res.status !== 201) throw new Error(`declare failed ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { publicId: string; version: number; [k: string]: any };
}
