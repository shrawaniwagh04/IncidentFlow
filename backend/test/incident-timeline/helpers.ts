import { randomUUID } from "node:crypto";
import request from "supertest";
import { harness, seedUser, type Harness } from "../access-control/helpers.js";
import { drain } from "../../src/modules/incident-lifecycle/outbox.js";
import { registerIncidentLifecycle } from "../../src/modules/incident-lifecycle/index.js";
import { MemoryStore as LifecycleMemory } from "../../src/modules/incident-lifecycle/store.memory.js";
import { registerIncidentTimeline } from "../../src/modules/incident-timeline/index.js";
import { MemoryStore as TimelineMemory } from "../../src/modules/incident-timeline/store.memory.js";
import type { DomainEvent } from "../../src/modules/incident-timeline/types.js";
import type { Role, User } from "../../src/modules/access-control/types.js";

export interface Api {
  get: (p: string) => request.Test;
  post: (p: string, b?: object) => request.Test;
  put: (p: string, b?: object) => request.Test;
  patch: (p: string, b?: object) => request.Test;
  delete: (p: string) => request.Test;
}
export interface TH extends Harness {
  ls: LifecycleMemory;
  ts: TimelineMemory;
  handleEvent: (e: DomainEvent) => Promise<void>;
  users: { admin: User; ic: User; other: User; stakeholder: User };
  services: { payments: number };
  as: (u: User) => Api;
  /** Delivers pending lifecycle events to the timeline consumer (what the outbox worker does). */
  pump: () => Promise<number>;
  /** Moves the clock the app sees. */
  advance: (ms: number) => void;
}

/** Access-control + lifecycle + timeline, all in memory; identity through the dev header (the stub). */
export async function timelineHarness(): Promise<TH> {
  const ls = new LifecycleMemory();
  const ts = new TimelineMemory();
  let handleEvent!: TH["handleEvent"];
  const h = harness({
    extra: (app) => {
      const clock = () => new Date(h.now.t);
      const log = (e: string, f?: Record<string, unknown>) => { h.logs.push(JSON.stringify({ e, f })); };
      registerIncidentLifecycle(app, { store: ls, log, clock });
      handleEvent = registerIncidentTimeline(app, { store: ts, incidents: ls, log, clock }).handleEvent;
    },
  });
  h.rt.config.devIdentityStub = true;
  const mk = (role: Role, name: string) => seedUser(h, { role, name, email: `${name.toLowerCase()}@org.com` });
  const users = { admin: await mk("admin", "Ada"), ic: await mk("responder", "Ivy"), other: await mk("responder", "Omar"), stakeholder: await mk("stakeholder", "Sam") };
  const payments = await ls.insertService("Payments", new Date(h.now.t));
  const as = (u: User): Api => {
    const w = (t: request.Test) => t.set("x-dev-user", u.email);
    return {
      get: (p) => w(request(h.app).get(p)),
      post: (p, b = {}) => w(request(h.app).post(p)).send(b),
      put: (p, b = {}) => w(request(h.app).put(p)).send(b),
      patch: (p, b = {}) => w(request(h.app).patch(p)).send(b),
      delete: (p) => w(request(h.app).delete(p)),
    };
  };
  return {
    ...h, ls, ts, handleEvent, users, services: { payments: payments.id }, as,
    pump: () => drain(ls, (e) => handleEvent(e as unknown as DomainEvent), () => new Date(h.now.t)),
    advance: (ms) => { h.now.t += ms; },
  };
}

/** Declares an incident (Omar declares, Ivy is IC). Returns its public id and version. */
export async function declare(h: TH, over: object = {}) {
  const res = await h.as(h.users.other).post("/api/incidents", {
    title: "Checkout failing", description: "5xx", severity: "SEV2", serviceIds: [h.services.payments], commanderId: h.users.ic.id, ...over,
  });
  if (res.status !== 201) throw new Error(`declare failed ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { publicId: string; version: number };
}

export const event = (incidentId: number, over: Partial<DomainEvent> = {}): DomainEvent => ({
  eventId: randomUUID(), type: "incident.status_changed", incidentId, actorId: null, at: new Date().toISOString(),
  payload: { publicId: `INC-${incidentId}`, before: { status: "investigating" }, after: { status: "mitigating" }, reason: null }, ...over,
});
