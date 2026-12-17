import express from "express";
import {
  errorHandler, notFoundHandler, publicRoute, registerAccessControl, securityHeaders,
} from "./modules/access-control/index.js";
import type { Runtime } from "./modules/access-control/runtime.js";

export interface AppDeps {
  accessControl?: Runtime;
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
  app.use(notFoundHandler);
  app.use(errorHandler(() => deps.accessControl));
  return app;
}
