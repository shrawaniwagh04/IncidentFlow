import express from "express";
import {
  errorHandler, notFoundHandler, publicRoute, registerAccessControl, securityHeaders,
} from "./modules/access-control/index.js";
import type { Runtime } from "./modules/access-control/runtime.js";
import { registerIncidentLifecycle, type LifecycleOptions } from "./modules/incident-lifecycle/index.js";
import { registerIncidentTimeline, type TimelineOptions } from "./modules/incident-timeline/index.js";
import { registerIncidentRoles, type RolesOptions } from "./modules/incident-roles/index.js";
import { registerIncidentVisibility, type VisibilityOptions } from "./modules/incident-visibility/index.js";

export interface AppDeps {
  accessControl?: Runtime;
  incidentLifecycle?: LifecycleOptions;
  incidentTimeline?: TimelineOptions;
  incidentRoles?: RolesOptions;
  incidentVisibility?: VisibilityOptions;
}

export function createApp(deps: AppDeps = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(securityHeaders(() => deps.accessControl));
  app.use(express.json({ limit: "100kb" }));
  app.get("/health", publicRoute(), (_req, res) => {
    res.json({ status: "ok" });
  });
  if (deps.accessControl) registerAccessControl(app, deps.accessControl);
  if (deps.accessControl && deps.incidentLifecycle) registerIncidentLifecycle(app, deps.incidentLifecycle);
  if (deps.accessControl && deps.incidentTimeline) registerIncidentTimeline(app, deps.incidentTimeline);
  if (deps.accessControl && deps.incidentRoles) registerIncidentRoles(app, deps.incidentRoles);
  if (deps.accessControl && deps.incidentVisibility) registerIncidentVisibility(app, deps.incidentVisibility);
  app.use(notFoundHandler);
  app.use(errorHandler(() => deps.accessControl));
  return app;
}
