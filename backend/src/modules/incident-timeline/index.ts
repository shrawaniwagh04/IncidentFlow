import type { Application } from "express";
import { getUsers } from "../access-control/index.js";
import { createConsumer } from "./consumer.js";
import { Metrics } from "./metrics.js";
import { registerRoutes } from "./routes.js";
import type { Deps } from "./service.js";
import type { Store } from "./store.js";
import type { IncidentReader } from "./types.js";

export interface TimelineOptions {
  store: Store;
  /** incident-lifecycle's store satisfies this structurally (read-only use). */
  incidents: IncidentReader;
  log: Deps["log"];
  clock?: () => Date;
  users?: Deps["users"];
  metrics?: Metrics;
}

/** One-line wiring from the app entry; call after registerAccessControl and before the 404 handler. */
export function registerIncidentTimeline(app: Application, o: TimelineOptions) {
  const deps: Deps = {
    store: o.store, incidents: o.incidents, log: o.log, clock: o.clock ?? (() => new Date()), metrics: o.metrics ?? new Metrics(),
    users: o.users ?? { getMany: getUsers },
  };
  registerRoutes(app, deps);
  /** Pass as the handler of incident-lifecycle's outbox worker (idempotent by eventId). */
  return { ...deps, handleEvent: createConsumer(deps) };
}

// Interface for other modules (design.md "API / interfaces" and "Events").
export { createConsumer } from "./consumer.js";
export { eventEnvelope, statusUpdatePostedEvent } from "./contract.js";
export { deliverPending, drain, startOutboxWorker } from "./outbox.js";
export type { StatusUpdateHandler } from "./outbox.js";
export type { DomainEvent, StatusUpdatePosted } from "./types.js";
export { KnexStore } from "./store.knex.js";
