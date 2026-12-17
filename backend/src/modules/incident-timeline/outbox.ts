import { backoffMs } from "../incident-lifecycle/index.js";
import type { Logger } from "../access-control/scrub.js";
import type { Store } from "./store.js";
import type { StatusUpdatePosted } from "./types.js";

/** slack-integration implements this. At-least-once; idempotent by `eventId`. */
export type StatusUpdateHandler = (event: StatusUpdatePosted) => Promise<void>;

/** Same delivery contract as the lifecycle outbox: a failing consumer only reschedules its own row (REQ-8). */
export async function deliverPending(store: Store, handler: StatusUpdateHandler, now: () => Date = () => new Date(), limit = 50) {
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

export async function drain(store: Store, handler: StatusUpdateHandler, now: () => Date = () => new Date()) {
  let total = 0;
  for (let i = 0; i < 100; i++) {
    const r = await deliverPending(store, handler, now);
    total += r.delivered;
    if (r.delivered === 0) break;
  }
  return total;
}

export function startOutboxWorker(store: Store, handler: StatusUpdateHandler, log: Logger, o: { intervalMs?: number; now?: () => Date } = {}) {
  const t = setInterval(() => { drain(store, handler, o.now).catch(() => log("timeline_outbox_worker_error")); }, o.intervalMs ?? 2000);
  t.unref();
  return () => clearInterval(t);
}
