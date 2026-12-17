import { randomUUID } from "node:crypto";
import type { Store } from "./store.js";
import type { OutboxRow, UserEventType } from "./types.js";

export interface UserEvent {
  eventId: string;
  type: UserEventType;
  userId: string;
  actorId: string | null;
  at: string;
  before: unknown;
  after: unknown;
}

/** Written in the same transaction as the change (REQ-15). */
export async function enqueueEvent(
  store: Store, at: Date,
  e: { type: UserEventType; userId: string; actorId: string | null; before: unknown; after: unknown },
) {
  const id = randomUUID();
  const payload: UserEvent = { eventId: id, type: e.type, userId: e.userId, actorId: e.actorId, at: at.toISOString(), before: e.before, after: e.after };
  await store.insertOutbox({ id, eventType: e.type, payload, createdAt: at });
}

export type EventHandler = (event: UserEvent) => Promise<void>;

/**
 * Delivers pending events after commit. A failing consumer only increments `attempts`;
 * it can never affect the change that produced the event. Consumers must be idempotent by eventId.
 */
export async function deliverPending(store: Store, handler: EventHandler, now: () => Date = () => new Date(), limit = 50) {
  return store.transaction(async (tx) => {
    const rows: OutboxRow[] = await tx.claimOutbox(limit);
    let delivered = 0;
    for (const row of rows) {
      try {
        await handler(row.payload as UserEvent);
        await tx.markOutbox(row.id, true, now());
        delivered++;
      } catch {
        await tx.markOutbox(row.id, false, now());
      }
    }
    return { claimed: rows.length, delivered };
  });
}

export function startOutboxWorker(store: Store, handler: EventHandler, intervalMs = 2000) {
  const t = setInterval(() => void deliverPending(store, handler).catch(() => undefined), intervalMs);
  t.unref();
  return () => clearInterval(t);
}
