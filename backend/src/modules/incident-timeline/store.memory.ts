import type { Cursor, Store } from "./store.js";
import type { DeadLetter, NewEntry, NewStatusUpdate, OutboxRow, StatusUpdate, TimelineEntry } from "./types.js";

interface State {
  seq: number;
  useq: number;
  oid: number;
  entries: TimelineEntry[];
  updates: StatusUpdate[];
  outbox: OutboxRow[];
  dead: DeadLetter[];
}
const clone = <T>(x: T): T => structuredClone(x);

/** In-memory store with real transaction rollback, so tests can prove "all or nothing" (TC-26). */
export class MemoryStore implements Store {
  private state: State;
  private inTx: boolean;
  private shared: { p: Promise<void> };

  constructor(shared?: { state: State; lock: { p: Promise<void> } }, inTx = false) {
    this.state = shared?.state ?? { seq: 0, useq: 0, oid: 0, entries: [], updates: [], outbox: [], dead: [] };
    this.shared = shared?.lock ?? { p: Promise.resolve() };
    this.inTx = inTx;
  }

  async transaction<T>(fn: (tx: Store) => Promise<T>): Promise<T> {
    if (this.inTx) return fn(this);
    const prev = this.shared.p;
    let release!: () => void;
    this.shared.p = new Promise<void>((r) => (release = r));
    await prev;
    const snapshot = clone(this.state);
    try {
      return await fn(new MemoryStore({ state: this.state, lock: this.shared }, true));
    } catch (e) {
      Object.assign(this.state, snapshot);
      throw e;
    } finally {
      release();
    }
  }

  async insertEntry(e: NewEntry) {
    if (e.sourceEventId && this.state.entries.some((x) => x.sourceEventId === e.sourceEventId)) return null;
    const row: TimelineEntry = { ...clone(e), seq: ++this.state.seq };
    this.state.entries.push(row);
    return clone(row);
  }
  async getEntry(id: string) { const r = this.state.entries.find((x) => x.id === id); return r ? clone(r) : null; }
  async listEntries(incidentId: number, o: { since: number; after: Cursor | null; limit: number }) {
    return this.state.entries
      .filter((e) => e.incidentId === incidentId && e.seq > o.since)
      .sort(byOrder)
      .filter((e) => !o.after || e.occurredAt.getTime() > o.after.occurredAt.getTime()
        || (e.occurredAt.getTime() === o.after.occurredAt.getTime() && e.seq > o.after.seq))
      .slice(0, o.limit).map(clone);
  }
  async maxSeq(incidentId: number) {
    return Math.max(0, ...this.state.entries.filter((e) => e.incidentId === incidentId).map((e) => e.seq));
  }
  async correctionsOf(ids: string[]) {
    return this.state.entries.filter((e) => e.correctsEntryId && ids.includes(e.correctsEntryId))
      .map((e) => ({ targetId: e.correctsEntryId!, correctionId: e.id }));
  }

  async insertStatusUpdate(u: NewStatusUpdate) {
    const row: StatusUpdate = { ...clone(u), seq: ++this.state.useq };
    this.state.updates.push(row);
    return clone(row);
  }
  async listStatusUpdates(incidentId: number, since: number, limit: number) {
    return this.state.updates.filter((u) => u.incidentId === incidentId && u.seq > since)
      .sort((a, b) => b.postedAt.getTime() - a.postedAt.getTime() || b.seq - a.seq).slice(0, limit).map(clone);
  }

  async insertDeadLetter(d: DeadLetter) { this.state.dead.push(clone(d)); }
  async countDeadLetters() { return this.state.dead.length; }

  async insertOutbox(e: Omit<OutboxRow, "id" | "deliveredAt" | "attempts">) {
    this.state.outbox.push({ ...clone(e), id: ++this.state.oid, deliveredAt: null, attempts: 0 });
  }
  async claimOutbox(limit: number, now: Date) {
    return this.state.outbox
      .filter((o) => !o.deliveredAt && o.nextAttemptAt <= now
        && !this.state.outbox.some((p) => p.incidentId === o.incidentId && !p.deliveredAt && p.id < o.id))
      .slice(0, limit).map(clone);
  }
  async markOutbox(id: number, delivered: boolean, at: Date, nextAttemptAt: Date) {
    const o = this.state.outbox.find((x) => x.id === id);
    if (!o) return;
    o.attempts++;
    if (delivered) o.deliveredAt = at; else o.nextAttemptAt = nextAttemptAt;
  }

  /** Test helpers. */
  all() { return this.state.entries.map(clone); }
  outboxRows() { return this.state.outbox.map(clone); }
  deadLetters() { return this.state.dead.map(clone); }
}

const byOrder = (a: TimelineEntry, b: TimelineEntry) => a.occurredAt.getTime() - b.occurredAt.getTime() || a.seq - b.seq;
