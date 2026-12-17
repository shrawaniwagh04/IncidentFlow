import type { DeadLetter, NewEntry, NewStatusUpdate, OutboxRow, StatusUpdate, StatusUpdatePosted, TimelineEntry } from "./types.js";

export interface Cursor { occurredAt: Date; seq: number }

/**
 * Persistence port: Knex/PostgreSQL in production, in-memory in unit tests. Rules live in services.
 * There is deliberately no update or delete method (REQ-1).
 */
export interface Store {
  transaction<T>(fn: (tx: Store) => Promise<T>): Promise<T>;

  /** Returns null when `sourceEventId` already exists (duplicate delivery, REQ-3). */
  insertEntry(e: NewEntry): Promise<TimelineEntry | null>;
  getEntry(id: string): Promise<TimelineEntry | null>;
  /** Entries with seq > since, ordered by (occurred_at, seq), after `cursor` when given. */
  listEntries(incidentId: number, o: { since: number; after: Cursor | null; limit: number }): Promise<TimelineEntry[]>;
  maxSeq(incidentId: number): Promise<number>;
  /** ids of entries that correct any of `ids` (the derived "corrected by"). */
  correctionsOf(ids: string[]): Promise<{ targetId: string; correctionId: string }[]>;

  insertStatusUpdate(u: NewStatusUpdate): Promise<StatusUpdate>;
  /** Newest first. */
  listStatusUpdates(incidentId: number, since: number, limit: number): Promise<StatusUpdate[]>;

  insertDeadLetter(d: DeadLetter): Promise<void>;
  countDeadLetters(): Promise<number>;

  insertOutbox(e: Omit<OutboxRow, "id" | "deliveredAt" | "attempts">): Promise<void>;
  /** Earliest undelivered row per incident that is due; FOR UPDATE SKIP LOCKED inside the transaction. */
  claimOutbox(limit: number, now: Date): Promise<OutboxRow[]>;
  markOutbox(id: number, delivered: boolean, at: Date, nextAttemptAt: Date): Promise<void>;
}
export type { StatusUpdatePosted };
