import type { Application, NextFunction, Request, Response } from "express";
import { z } from "zod";
import { getCurrentUser, requireRole } from "../access-control/index.js";
import { parseListQuery } from "./query.js";
import * as svc from "./service.js";

const publicId = z.string().regex(/^INC-\d{1,9}$/);

/** Registers with full paths so the route-coverage test can see every guard. Read-only: GET routes only. */
export function registerRoutes(app: Application, d: svc.Deps) {
  const h = (fn: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response, next: NextFunction) => { fn(req, res).catch(next); };
  const any = requireRole("admin", "responder", "stakeholder");
  /** Sends JSON with an ETag; Express answers 304 itself when If-None-Match matches (req.fresh). Counted for the 304 ratio metric. */
  const send = (endpoint: string, req: Request, res: Response, out: { body: unknown; etag: string }) => {
    res.set("ETag", out.etag).set("Cache-Control", "private, no-cache");
    if (req.fresh) d.metrics.markNotModified(endpoint);
    res.json(out.body);
  };

  app.get("/api/dashboard", any, h(async (req, res) => { send("dashboard", req, res, await svc.dashboard(d)); }));
  app.get("/api/incidents", any, h(async (req, res) => {
    send("list", req, res, await svc.list(d, parseListQuery(req.query, getCurrentUser())));
  }));
  app.get("/api/incidents/:publicId/version", any, h(async (req, res) => {
    send("version", req, res, await svc.version(d, publicId.parse(req.params.publicId)));
  }));
}
