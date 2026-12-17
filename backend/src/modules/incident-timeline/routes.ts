import type { Application, NextFunction, Request, Response } from "express";
import { z } from "zod";
import { getCurrentUser, requireRole } from "../access-control/index.js";
import { badRequest } from "./errors.js";
import * as svc from "./service.js";

const P = "/api";
const publicId = z.string().regex(/^INC-\d{1,9}$/);
const text = (max: number) => z.string().trim().min(1).max(max);
const occurredAt = z.iso.datetime({ offset: true }).optional();
const noteBody = z.object({ body: text(4000), occurredAt });
const updateBody = z.object({ message: text(2000) });
const timelineQuery = z.object({
  since: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(svc.PAGE_MAX).default(svc.PAGE_MAX),
  cursor: z.string().max(200).optional(),
});
const updatesQuery = z.object({ since: z.coerce.number().int().min(0).default(0) });
const includeQuery = z.string().max(50).default("timeline,updates");

/** Full paths on `app` so the route-coverage test can see every guard. There is no PUT/PATCH/DELETE route (REQ-1). */
export function registerRoutes(app: Application, d: svc.Deps) {
  const h = (fn: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response, next: NextFunction) => { fn(req, res).catch(next); };
  const id = (req: Request) => publicId.parse(req.params.publicId);
  const user = () => getCurrentUser();
  const writer = requireRole("admin", "responder");
  const any = requireRole("admin", "responder", "stakeholder");

  app.get(`${P}/incidents/:publicId/timeline`, writer, h(async (req, res) => {
    const q = timelineQuery.parse(req.query);
    res.json(await svc.listTimeline(d, id(req), q));
  }));
  app.post(`${P}/incidents/:publicId/timeline/notes`, writer, h(async (req, res) => {
    res.status(201).json(await svc.addNote(d, user(), id(req), noteBody.parse(req.body)));
  }));
  app.post(`${P}/incidents/:publicId/timeline/:entryId/corrections`, writer, h(async (req, res) => {
    const entryId = z.uuid().parse(req.params.entryId);
    res.status(201).json(await svc.addCorrection(d, user(), id(req), entryId, noteBody.parse(req.body)));
  }));

  app.get(`${P}/incidents/:publicId/updates`, any, h(async (req, res) => {
    res.json(await svc.listUpdates(d, id(req), updatesQuery.parse(req.query).since));
  }));
  app.post(`${P}/incidents/:publicId/updates`, writer, h(async (req, res) => {
    res.status(201).json(await svc.postUpdate(d, user(), id(req), updateBody.parse(req.body).message));
  }));

  app.get(`${P}/incidents/:publicId/export.md`, writer, h(async (req, res) => {
    const parts = includeQuery.parse(req.query.include).split(",").map((s) => s.trim());
    if (!parts.length || parts.some((p) => p !== "timeline" && p !== "updates")) throw badRequest("include must be timeline, updates or both.", { include: "Use timeline, updates or timeline,updates." });
    const pid = id(req);
    const md = await svc.exportMarkdown(d, pid, { timeline: parts.includes("timeline"), updates: parts.includes("updates") });
    res.type("text/markdown; charset=utf-8").set("Content-Disposition", `attachment; filename=${pid}-timeline.md`).send(md);
  }));
}
