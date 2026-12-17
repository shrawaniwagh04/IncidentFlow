import type { Logger } from "../access-control/scrub.js";
import type { Store } from "./store.js";
import type { IncidentEvent } from "./types.js";

/** Consumers (timeline, Slack, Jira) implement this. They must be idempotent by `eventId`; delivery is at-least-once. */
export type EventHandler = (event: IncidentEvent) => Promise<void>;

const BASE_MS = 1000;
const MAX_MS = 5 * 60_000;
/** Exponential backoff: 1 s, 2 s, 4 s … capped at 5 min. `attempts` is the count already made. */
export const backoffMs = (attempts: number) => Math.min(MAX_MS, BASE_MS * 2 ** attempts);

/**
 * Delivers due events after commit. A failing consumer only reschedules its own row; it can never touch the
 * incident write (REQ-13). Only the earliest undelivered row per incident is claimed, so per-incident order
 * holds across retries. The claim lock is held while the handler runs, so two workers never deliver the same row.
 */
export async function deliverPending(store: Store, handler: EventHandler, now: () => Date = () => new Date(), limit = 50) {
  return store.transaction(async (tx) => {
    const rows = await tx.claimOutbox(limit, now());
    let delivered = 0;
    for (const row of rows) {
      const at = now();
      try {
        await handler(row.payload);
        await tx.markOutbox(row.id, true, at, at);
        delivered++;
      } catch {
        await tx.markOutbox(row.id, false, at, new Date(at.getTime() + backoffMs(row.attempts)));
      }
    }
    return { claimed: rows.length, delivered };
  });
}

/** Drains until nothing more is deliverable now (a multi-event incident needs one pass per event). */
export async function drain(store: Store, handler: EventHandler, now: () => Date = () => new Date()) {
  let total = 0;
  for (let i = 0; i < 100; i++) {
    const r = await deliverPending(store, handler, now);
    total += r.delivered;
    if (r.delivered === 0) break;
  }
  return total;
}

export const BACKLOG_ALERT_MS = 5 * 60_000;

/** Polling worker. Logs backlog size/age and warns past the threshold (T-28). */
export function startOutboxWorker(
  store: Store, handler: EventHandler, log: Logger,
  o: { intervalMs?: number; now?: () => Date; alertAfterMs?: number } = {},
) {
  const now = o.now ?? (() => new Date());
  const tick = async () => {
    try {
      await drain(store, handler, now);
      const s = await store.outboxStats(now());
      if (s.oldestAgeMs > (o.alertAfterMs ?? BACKLOG_ALERT_MS)) log("incident_outbox_backlog_alert", s);
    } catch {
      log("incident_outbox_worker_error");
    }
  };
  const t = setInterval(() => void tick(), o.intervalMs ?? 2000);
  t.unref();
  return () => clearInterval(t);
}
