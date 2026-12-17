import type { Application } from "express";
import { notFoundHandler } from "./guard.js";
import { errorHandler, securityHeaders } from "./http.js";
import { setRuntime } from "./identity.js";
import { registerRoutes } from "./routes.js";
import type { Runtime } from "./runtime.js";

/** One-line wiring from the app entry. Must be called before other modules register their routes. */
export function registerAccessControl(app: Application, rt: Runtime, opts?: Parameters<typeof registerRoutes>[1]) {
  setRuntime(rt);
  app.locals.accessControl = rt;
  registerRoutes(app, opts);
}

export { securityHeaders, errorHandler, notFoundHandler };

// Interface for other modules (design.md "API / interfaces").
export { getCurrentUser, getRequestContext, requireRole, authenticated, publicRoute, listRoutes } from "./guard.js";
export { getUser, getUsers, lookupUsers } from "./identity.js";
export { actAs } from "./principals.js";
export type { CurrentUser, Role, UserSummary, UserEventType } from "./types.js";
export type { UserEvent } from "./outbox.js";
