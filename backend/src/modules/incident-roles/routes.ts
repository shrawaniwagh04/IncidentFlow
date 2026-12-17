import type { Application, NextFunction, Request, Response } from "express";
import { z } from "zod";
import { getCurrentUser, requireRole } from "../access-control/index.js";
import * as svc from "./service.js";
import { MAX_LABEL, MAX_NOTE } from "./types.js";

const P = "/api/incidents/:publicId";
const publicId = z.string().regex(/^INC-\d{1,9}$/);
// Label: free text, trimmed, empty means "no label". It is stored as plain text and escaped by the UI on output.
const label = z.string().trim().max(MAX_LABEL).transform((s) => (s === "" ? null : s));
const note = z.string().trim().max(MAX_NOTE).transform((s) => (s === "" ? null : s)).optional().transform((s) => s ?? null);
const handoffBody = z.object({ toUserId: z.uuid(), expectedCommanderId: z.uuid(), note });
const addBody = z.object({ userId: z.uuid(), label: label.nullish().transform((s) => s ?? null) });
const labelBody = z.object({ label: label.nullable() });

/** Registers with full paths so the route-coverage test can see every guard. */
export function registerRoutes(app: Application, d: svc.Deps) {
  // A stale handoff becomes 409 with the current people summary (REQ-13).
  const h = (fn: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response, next: NextFunction) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (e instanceof svc.CommanderConflictError) {
        const current = await svc.getPeople(d, e.publicId).catch(() => null);
        res.status(409).json({ code: "commander_changed", message: "The Incident Commander changed. Review who is in charge and try again.", current });
        return;
      }
      next(e);
    }
  };
  const id = (req: Request) => publicId.parse(req.params.publicId);
  const user = () => getCurrentUser();
  const any = requireRole("admin", "responder", "stakeholder");
  const writer = requireRole("admin", "responder"); // IC-or-Admin is enforced in the service (needs the incident)
  const history = requireRole("admin", "responder"); // Stakeholders see no change history (docs/CONTEXT.md, lifecycle Q-4)

  app.get(`${P}/people`, any, h(async (req, res) => { res.json(await svc.getPeople(d, id(req))); }));
  app.get(`${P}/people/changes`, history, h(async (req, res) => { res.json({ items: await svc.listRoleChanges(d, id(req)) }); }));
  app.put(`${P}/commander`, writer, h(async (req, res) => {
    res.json(await svc.changeCommander(d, user(), id(req), handoffBody.parse(req.body)));
  }));
  app.post(`${P}/responders`, writer, h(async (req, res) => {
    res.status(201).json(await svc.addResponder(d, user(), id(req), addBody.parse(req.body)));
  }));
  app.patch(`${P}/responders/:userId`, writer, h(async (req, res) => {
    res.json(await svc.setLabel(d, user(), id(req), z.uuid().parse(req.params.userId), labelBody.parse(req.body).label));
  }));
  app.delete(`${P}/responders/:userId`, writer, h(async (req, res) => {
    await svc.removeResponder(d, user(), id(req), z.uuid().parse(req.params.userId));
    res.status(204).end();
  }));
}
