import type { Application } from "express";
import { getUser, getUsers } from "../access-control/index.js";
import { Metrics } from "./metrics.js";
import { registerRoutes } from "./routes.js";
import { isCommander, type Deps } from "./service.js";
import type { Store } from "./store.js";

export interface LifecycleOptions {
  store: Store;
  log: Deps["log"];
  clock?: () => Date;
  users?: Deps["users"];
  metrics?: Metrics;
}

/** One-line wiring from the app entry; call after registerAccessControl and before the 404 handler. */
export function registerIncidentLifecycle(app: Application, o: LifecycleOptions): Deps & { isCommander(incidentId: number, userId: string): Promise<boolean> } {
  const deps: Deps = {
    store: o.store, log: o.log, clock: o.clock ?? (() => new Date()), metrics: o.metrics ?? new Metrics(),
    users: o.users ?? { get: getUser, getMany: getUsers },
  };
  registerRoutes(app, deps);
  return { ...deps, isCommander: (incidentId, userId) => isCommander(deps, incidentId, userId) };
}

// Interface for other modules (design.md "API / interfaces" and "Events produced").
export type { Deps as LifecycleDeps } from "./service.js";
export { deliverPending, drain, startOutboxWorker, backoffMs } from "./outbox.js";
export type { EventHandler } from "./outbox.js";
export type { IncidentEvent, EventType, Status, SeverityKey } from "./types.js";
export { KnexStore } from "./store.knex.js";
