import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Logger } from "../access-control/scrub.js";
import type { Metrics } from "./metrics.js";
import type { Store } from "./store.js";
import { genericText, renderEvent } from "./templates.js";
import type { DomainEvent, IncidentReader } from "./types.js";

const envelope = z.object({
  eventId: z.string().min(1).max(100),
  type: z.string().min(1).max(100),
  incidentId: z.number().int().positive(),
  actorId: z.uuid().nullish(),
  at: z.iso.datetime({ offset: true }),
  payload: z.unknown().optional(),
});

export interface ConsumerDeps {
  store: Store;
  incidents: IncidentReader;
  clock: () => Date;
  log: Logger;
  metrics: Metrics;
}

/**
 * Event consumer (REQ-2, REQ-3). Plug it into the outbox worker as the handler.
 *  - Duplicate delivery: the unique `source_event_id` makes the second insert a no-op, then the event is acked.
 *  - Malformed event or unknown incident: parked in the dead-letter table and ACKED, so it cannot block later events.
 *  - A database failure THROWS, so the worker retries that row (and only that incident's later rows wait).
 *  - Per-incident order is the worker's (it only delivers the earliest undelivered row per incident).
 */
export function createConsumer(d: ConsumerDeps) {
  const dead = async (event: unknown, error: string) => {
    d.metrics.deadLetters++;
    await d.store.insertDeadLetter({ at: d.clock(), event, error });
    d.log("timeline_dead_letter", { error }); // never the payload: it can hold user text
  };

  return async function handleEvent(raw: DomainEvent): Promise<void> {
    const parsed = envelope.safeParse(raw);
    if (!parsed.success) return dead(raw, "malformed event: " + parsed.error.issues.map((i) => i.path.join(".") || "event").join(", "));
    const ev = parsed.data as DomainEvent;
    if (!(await d.incidents.getIncidentById(ev.incidentId))) return dead(raw, `unknown incident ${ev.incidentId}`);

    let body: string;
    try { body = renderEvent(ev); } catch { body = genericText(ev.type); } // a template bug must not block the feed
    const now = d.clock();
    const at = new Date(ev.at);
    const entry = await d.store.insertEntry({
      id: randomUUID(), incidentId: ev.incidentId, kind: "system", eventType: ev.type, actorId: ev.actorId ?? null,
      occurredAt: at, recordedAt: now, body, payload: ev.payload ?? null, correctsEntryId: null, sourceEventId: ev.eventId,
    });
    d.metrics.recordLag(now.getTime() - at.getTime());
    if (!entry) { d.metrics.duplicates++; return; }
    d.metrics.consumed++;
    d.log("timeline_event_consumed", { eventType: ev.type, incidentId: ev.incidentId, entryId: entry.id });
  };
}
