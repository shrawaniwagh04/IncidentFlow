import type { Application, NextFunction, Request, Response } from "express";
import { z } from "zod";
import { getCurrentUser, requireRole } from "../access-control/index.js";
import { StaleVersionError } from "./errors.js";
import * as svc from "./service.js";
import { SEVERITY_KEYS, STATUSES } from "./types.js";

const P = "/api";
const WRITERS = ["admin", "responder"] as const;

const version = z.number().int().positive();
const reason = z.string().trim().max(500).optional();
const serviceIds = z.array(z.number().int().positive()).max(50);
const body = { title: z.string().trim().min(1).max(200), description: z.string().max(10_000) };

const declareBody = z.object({
  ...body, description: body.description.default(""), severity: z.enum(SEVERITY_KEYS),
  serviceIds: serviceIds.min(1), commanderId: z.uuid(),
});
const patchBody = z.object({ version, title: body.title.optional(), description: body.description.optional(), serviceIds: serviceIds.optional() });
const severityBody = z.object({ version, severity: z.enum(SEVERITY_KEYS), reason });
const statusBody = z.object({ version, status: z.enum(STATUSES), reason, resolutionSummary: z.string().max(2000).optional() });
const versionBody = z.object({ version });
const severityText = z.object({ description: z.string().trim().min(1).max(500) }).strict(); // `key` can never be edited
const serviceName = z.string().trim().min(1).max(100);
const publicId = z.string().regex(/^INC-\d{1,9}$/);

/** Registers on the app with full paths so the route-coverage test can see every guard. */
export function registerRoutes(app: Application, d: svc.Deps) {
  // Wraps async handlers; a stale write becomes 409 with the current incident (REQ-16).
  const h = (fn: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response, next: NextFunction) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (e instanceof StaleVersionError) {
        const current = await svc.getIncidentView(d, e.publicId).catch(() => null);
        res.status(409).json({ code: "stale_version", message: "This incident was changed by someone else. Review the current values and try again.", current });
        return;
      }
      next(e);
    }
  };
  const id = (req: Request) => publicId.parse(req.params.publicId);
  const user = () => getCurrentUser();
  const any = requireRole("admin", "responder", "stakeholder");
  const writer = requireRole(...WRITERS);
  const admin = requireRole("admin");

  app.post(`${P}/incidents`, writer, h(async (req, res) => {
    res.status(201).json(await svc.declare(d, user(), declareBody.parse(req.body)));
  }));
  app.get(`${P}/incidents/:publicId`, any, h(async (req, res) => {
    res.json(await svc.getIncidentView(d, id(req)));
  }));
  app.patch(`${P}/incidents/:publicId`, writer, h(async (req, res) => {
    res.json(await svc.edit(d, user(), id(req), patchBody.parse(req.body)));
  }));
  app.post(`${P}/incidents/:publicId/severity`, writer, h(async (req, res) => {
    res.json(await svc.changeSeverity(d, user(), id(req), severityBody.parse(req.body)));
  }));
  app.post(`${P}/incidents/:publicId/status`, writer, h(async (req, res) => {
    res.json(await svc.changeStatus(d, user(), id(req), statusBody.parse(req.body)));
  }));
  app.post(`${P}/incidents/:publicId/archive`, admin, h(async (req, res) => {
    res.json(await svc.archive(d, user(), id(req), versionBody.parse(req.body).version));
  }));
  app.post(`${P}/incidents/:publicId/unarchive`, admin, h(async (req, res) => {
    res.json(await svc.unarchive(d, user(), id(req), versionBody.parse(req.body).version));
  }));
  app.get(`${P}/incidents/:publicId/changes`, writer, h(async (req, res) => {
    res.json({ items: await svc.listChanges(d, id(req)) });
  }));

  app.get(`${P}/severities`, any, h(async (_req, res) => { res.json({ items: await svc.listSeverities(d) }); }));
  app.put(`${P}/severities/:key`, admin, h(async (req, res) => {
    const key = z.enum(SEVERITY_KEYS).parse(req.params.key);
    res.json(await svc.updateSeverity(d, user(), key, severityText.parse(req.body).description));
  }));

  app.get(`${P}/services`, any, h(async (req, res) => {
    const a = z.enum(["true", "false"]).optional().parse(req.query.active);
    res.json({ items: await svc.listServices(d, a === undefined ? undefined : a === "true") });
  }));
  app.post(`${P}/services`, admin, h(async (req, res) => {
    res.status(201).json(await svc.createService(d, user(), z.object({ name: serviceName }).parse(req.body).name));
  }));
  app.patch(`${P}/services/:id`, admin, h(async (req, res) => {
    const sid = z.coerce.number().int().positive().parse(req.params.id);
    const patch = z.object({ name: serviceName.optional(), active: z.boolean().optional() }).refine((p) => p.name !== undefined || p.active !== undefined, "Nothing to change").parse(req.body);
    res.json(await svc.updateService(d, user(), sid, patch));
  }));
}
