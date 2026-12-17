import type { Application } from "express";
import { getUsers } from "../access-control/index.js";
import { VisibilityMetrics } from "./metrics.js";
import { registerRoutes } from "./routes.js";
import type { Deps } from "./service.js";
import type { VisibilityStore } from "./store.js";

export interface VisibilityOptions {
  store: VisibilityStore;
  log: Deps["log"];
  clock?: () => Date;
  users?: Deps["users"];
  metrics?: VisibilityMetrics;
}

/** One-line wiring from the app entry; call after registerAccessControl and before the 404 handler. */
export function registerIncidentVisibility(app: Application, o: VisibilityOptions): Deps {
  const deps: Deps = {
    store: o.store, log: o.log, clock: o.clock ?? (() => new Date()), metrics: o.metrics ?? new VisibilityMetrics(),
    users: o.users ?? { getMany: getUsers },
  };
  registerRoutes(app, deps);
  return deps;
}

export type { Deps as VisibilityDeps } from "./service.js";
export type { VisibilityStore } from "./store.js";
export { KnexVisibilityStore } from "./store.knex.js";
export type { IncidentRow } from "./types.js";
