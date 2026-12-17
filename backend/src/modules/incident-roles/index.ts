import type { Application } from "express";
import { getUser, getUsers } from "../access-control/index.js";
import { RolesMetrics } from "./metrics.js";
import { registerRoutes } from "./routes.js";
import type { Deps } from "./service.js";
import type { RolesStore } from "./store.js";

export interface RolesOptions {
  store: RolesStore;
  log: Deps["log"];
  clock?: () => Date;
  users?: Deps["users"];
  metrics?: RolesMetrics;
}

/** One-line wiring from the app entry; call after registerAccessControl and before the 404 handler. */
export function registerIncidentRoles(app: Application, o: RolesOptions): Deps {
  const deps: Deps = {
    store: o.store, log: o.log, clock: o.clock ?? (() => new Date()), metrics: o.metrics ?? new RolesMetrics(),
    users: o.users ?? { get: getUser, getMany: getUsers },
  };
  registerRoutes(app, deps);
  return deps;
}

export type { Deps as RolesDeps } from "./service.js";
export type { RolesStore } from "./store.js";
export { KnexRolesStore } from "./store.knex.js";
export { ROLE_EVENT_TYPES } from "./types.js";
export type { RoleEventType } from "./types.js";
