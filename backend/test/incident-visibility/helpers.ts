import request from "supertest";
import { harness, seedUser, type Harness } from "../access-control/helpers.js";
import type { Api } from "../incident-lifecycle/helpers.js";
import { registerIncidentLifecycle } from "../../src/modules/incident-lifecycle/index.js";
import { MemoryStore as LifecycleMemoryStore } from "../../src/modules/incident-lifecycle/store.memory.js";
import type { SeverityKey, Status } from "../../src/modules/incident-lifecycle/types.js";
import { registerIncidentVisibility } from "../../src/modules/incident-visibility/index.js";
import type { Deps } from "../../src/modules/incident-visibility/service.js";
import { MemoryVisibilityStore } from "../../src/modules/incident-visibility/store.memory.js";
import type { Role, User } from "../../src/modules/access-control/types.js";

export interface VH extends Harness {
  ls: LifecycleMemoryStore;
  deps: Deps;
  users: { admin: User; ic: User; other: User; stakeholder: User };
  services: { payments: number; search: number; auth: number };
  as: (u: User) => Api;
  anon: () => request.Agent;
  seed: (o?: Seed) => Promise<{ id: number; publicId: string }>;
  day: (daysAgo: number) => Date;
}

export interface Seed {
  title?: string; description?: string; severity?: SeverityKey; status?: Status; services?: number[]; ic?: User;
  declaredAgo?: number; updatedAgo?: number; resolvedAgo?: number; archived?: boolean;
}

/** Access-control + lifecycle + visibility, all in memory, identified by the dev header `x-dev-user`. Incidents are seeded straight into the lifecycle store so dates are exact. */
export async function visibilityHarness(): Promise<VH> {
  const ls = new LifecycleMemoryStore();
  let deps!: Deps;
  const h = harness({
    extra: (app) => {
      const log = (e: string, f?: Record<string, unknown>) => { h.logs.push(JSON.stringify({ e, f })); };
      const clock = () => new Date(h.now.t);
      registerIncidentLifecycle(app, { store: ls, log, clock });
      deps = registerIncidentVisibility(app, { store: new MemoryVisibilityStore(ls), log, clock });
    },
  });
  h.rt.config.devIdentityStub = true;
  const mk = (role: Role, name: string) => seedUser(h, { role, name, email: `${name.toLowerCase()}@org.com` });
  const users = { admin: await mk("admin", "Ada"), ic: await mk("responder", "Ivy"), other: await mk("responder", "Omar"), stakeholder: await mk("stakeholder", "Sam") };
  const t0 = new Date(h.now.t);
  const payments = await ls.insertService("Payments", t0);
  const search = await ls.insertService("Search", t0);
  const auth = await ls.insertService("Auth", t0);
  const day = (daysAgo: number) => new Date(h.now.t - daysAgo * 86_400_000);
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
  const seed = async (o: Seed = {}) => {
    const declared = day(o.declaredAgo ?? 1);
    const inc = await ls.insertIncident({
      title: o.title ?? "Checkout failing", description: o.description ?? "", severity: o.severity ?? "SEV2", status: "investigating",
      commanderId: (o.ic ?? users.ic).id, declaredBy: users.other.id, declaredAt: declared,
    }, o.services ?? [payments.id], declared);
    const status = o.status ?? "investigating";
    const patch = {
      status,
      ...(status === "resolved" ? { resolutionSummary: "Fixed", resolvedAt: day(o.resolvedAgo ?? 0) } : {}),
      ...(o.archived ? { archivedAt: day(0) } : {}),
    };
    await ls.updateIncident(inc.id, patch, 1, day(o.updatedAgo ?? o.declaredAgo ?? 1));
    return { id: inc.id, publicId: inc.publicId };
  };
  return { ...h, ls, deps, users, services: { payments: payments.id, search: search.id, auth: auth.id }, as, anon: () => request.agent(h.app), seed, day };
}
