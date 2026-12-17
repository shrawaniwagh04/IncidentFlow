import type { Knex } from "knex";
import type { Cursor, Store } from "./store.js";
import type { DeadLetter, NewEntry, NewStatusUpdate, OutboxRow, StatusUpdate, TimelineEntry } from "./types.js";

type Row = Record<string, any>;

const toEntry = (r: Row): TimelineEntry => ({
  id: r.id, seq: Number(r.seq), incidentId: r.incident_id, kind: r.kind, eventType: r.event_type, actorId: r.actor_id,
  occurredAt: r.occurred_at, recordedAt: r.recorded_at, body: r.body, payload: r.payload,
  correctsEntryId: r.corrects_entry_id, sourceEventId: r.source_event_id,
});
const toUpdate = (r: Row): StatusUpdate => ({
  id: r.id, seq: Number(r.seq), incidentId: r.incident_id, actorId: r.actor_id, postedAt: r.posted_at,
  statusSnapshot: r.status_snapshot, message: r.message, entryId: r.entry_id,
});
const toOutbox = (r: Row): OutboxRow => ({
  id: Number(r.id), eventId: r.event_id, eventType: r.event_type, incidentId: r.incident_id, payload: r.payload,
  createdAt: r.created_at, deliveredAt: r.delivered_at, attempts: r.attempts, nextAttemptAt: r.next_attempt_at,
});

/** PostgreSQL store. Parameterised queries only. */
export class KnexStore implements Store {
  constructor(private db: Knex | Knex.Transaction) {}

  transaction<T>(fn: (tx: Store) => Promise<T>): Promise<T> {
    if ("commit" in this.db) return fn(this);
    return (this.db as Knex).transaction((trx) => fn(new KnexStore(trx)));
  }

  async insertEntry(e: NewEntry) {
    const [r] = await this.db("timeline_entry").insert({
      id: e.id, incident_id: e.incidentId, kind: e.kind, event_type: e.eventType, actor_id: e.actorId,
      occurred_at: e.occurredAt, recorded_at: e.recordedAt, body: e.body,
      payload: e.payload === null || e.payload === undefined ? null : JSON.stringify(e.payload),
      corrects_entry_id: e.correctsEntryId, source_event_id: e.sourceEventId,
    }).onConflict("source_event_id").ignore().returning("*");
    return r ? toEntry(r) : null;
  }
  async getEntry(id: string) {
    const r = await this.db("timeline_entry").where({ id }).first();
    return r ? toEntry(r) : null;
  }
  async listEntries(incidentId: number, o: { since: number; after: Cursor | null; limit: number }) {
    const q = this.db("timeline_entry").where("incident_id", incidentId).andWhere("seq", ">", o.since);
    if (o.after) q.andWhereRaw("(occurred_at, seq) > (?, ?)", [o.after.occurredAt, o.after.seq]);
    return (await q.orderBy([{ column: "occurred_at" }, { column: "seq" }]).limit(o.limit)).map(toEntry);
  }
  async maxSeq(incidentId: number) {
    const r = await this.db("timeline_entry").where("incident_id", incidentId).max({ m: "seq" }).first();
    return Number(r?.m ?? 0);
  }
  async correctionsOf(ids: string[]) {
    if (!ids.length) return [];
    const rows = await this.db("timeline_entry").whereIn("corrects_entry_id", ids).select("id", "corrects_entry_id");
    return rows.map((r: Row) => ({ targetId: r.corrects_entry_id as string, correctionId: r.id as string }));
  }

  async insertStatusUpdate(u: NewStatusUpdate) {
    const [r] = await this.db("status_update").insert({
      id: u.id, incident_id: u.incidentId, actor_id: u.actorId, posted_at: u.postedAt,
      status_snapshot: u.statusSnapshot, message: u.message, entry_id: u.entryId,
    }).returning("*");
    return toUpdate(r);
  }
  async listStatusUpdates(incidentId: number, since: number, limit: number) {
    return (await this.db("status_update").where("incident_id", incidentId).andWhere("seq", ">", since)
      .orderBy([{ column: "posted_at", order: "desc" }, { column: "seq", order: "desc" }]).limit(limit)).map(toUpdate);
  }

  async insertDeadLetter(d: DeadLetter) {
    await this.db("timeline_dead_letter").insert({ at: d.at, event: JSON.stringify(d.event ?? null), error: d.error });
  }
  async countDeadLetters() {
    const r = await this.db("timeline_dead_letter").count({ n: "*" }).first();
    return Number(r?.n ?? 0);
  }

  async insertOutbox(e: Omit<OutboxRow, "id" | "deliveredAt" | "attempts">) {
    await this.db("timeline_outbox").insert({
      event_id: e.eventId, event_type: e.eventType, incident_id: e.incidentId, payload: JSON.stringify(e.payload),
      created_at: e.createdAt, next_attempt_at: e.nextAttemptAt,
    });
  }
  async claimOutbox(limit: number, now: Date) {
    const { rows } = await this.db.raw(
      `SELECT o.* FROM timeline_outbox o
        WHERE o.delivered_at IS NULL AND o.next_attempt_at <= ?
          AND NOT EXISTS (SELECT 1 FROM timeline_outbox p WHERE p.incident_id = o.incident_id AND p.delivered_at IS NULL AND p.id < o.id)
        ORDER BY o.id LIMIT ? FOR UPDATE OF o SKIP LOCKED`,
      [now, limit],
    );
    return (rows as Row[]).map(toOutbox);
  }
  async markOutbox(id: number, delivered: boolean, at: Date, nextAttemptAt: Date) {
    await this.db("timeline_outbox").where({ id }).update({
      attempts: this.db.raw("attempts + 1"),
      ...(delivered ? { delivered_at: at } : { next_attempt_at: nextAttemptAt }),
    });
  }
}
