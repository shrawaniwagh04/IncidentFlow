import { z } from "zod";

/**
 * Shared event contract (T-3): `{eventId, type, incidentId, actorId?, at, payload}`. Every producer (lifecycle, roles,
 * action-item, integrations) must emit this shape; the consumer validates it and parks anything else in the dead-letter table.
 */
export const eventEnvelope = z.object({
  eventId: z.string().min(1).max(100),
  type: z.string().min(1).max(100),
  incidentId: z.number().int().positive(),
  actorId: z.uuid().nullish(),
  at: z.iso.datetime({ offset: true }),
  payload: z.unknown().optional(),
});

/** What slack-integration receives for `incident.status_update_posted` (T-17). */
export const statusUpdatePostedEvent = eventEnvelope.extend({
  type: z.literal("incident.status_update_posted"),
  actorId: z.uuid(),
  payload: z.object({
    publicId: z.string().regex(/^INC-\d+$/),
    updateId: z.uuid(),
    status: z.enum(["investigating", "identified", "mitigating", "monitoring", "resolved"]),
    message: z.string().min(1).max(2000),
  }),
});
