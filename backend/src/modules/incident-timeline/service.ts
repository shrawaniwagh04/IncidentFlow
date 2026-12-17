import { randomUUID } from "node:crypto";
import type { CurrentUser } from "../access-control/index.js";
import type { Logger } from "../access-control/scrub.js";
import { badRequest, invalid, notFound } from "./errors.js";
import { renderMarkdown, type ExportEntry, type ExportUpdate } from "./export.js";
import type { Metrics } from "./metrics.js";
import type { Cursor, Store } from "./store.js";
import type { IncidentHeader, IncidentReader, StatusUpdate, StatusUpdatePosted, TimelineEntry } from "./types.js";

export interface UserDirectory { getMany(ids: string[]): Promise<{ id: string; displayName: string }[]> }

export interface Deps {
  store: Store;
  incidents: IncidentReader;
  users: UserDirectory;
  clock: () => Date;
  log: Logger;
  metrics: Metrics;
}

export const SKEW_MS = 60_000;
export const PAGE_MAX = 200;
/** Updates are few per incident; the cap only guards the Stakeholder-facing read. Export reads up to EXPORT_MAX. */
const UPDATES_MAX = 200;
const EXPORT_MAX = 10_000;
const STATUS_LABEL: Record<string, string> = {
  investigating: "Investigating", identified: "Identified", mitigating: "Mitigating", monitoring: "Monitoring", resolved: "Resolved",
};

// ---------- helpers ----------

async function timed<T>(d: Deps, action: string, actor: CurrentUser, publicId: string, fn: () => Promise<T>): Promise<T> {
  const t0 = performance.now();
  try {
    const out = await fn();
    const ms = performance.now() - t0;
    d.metrics.recordWrite(ms);
    d.log("timeline_write", { publicId, actor: actor.id, action, outcome: "ok", latencyMs: Math.round(ms) }); // never the text
    return out;
  } catch (e) {
    d.metrics.failures++;
    d.log("timeline_write", { publicId, actor: actor.id, action, outcome: "rejected", code: (e as { code?: string }).code });
    throw e;
  }
}

async function incidentOr404(d: Deps, publicId: string): Promise<IncidentHeader> {
  const inc = await d.incidents.getIncidentByPublicId(publicId);
  if (!inc) throw notFound("Incident not found");
  return inc;
}
/** REQ-15: archived incidents take no writes; Resolved ones do. */
function assertWritable(inc: IncidentHeader) {
  if (inc.archivedAt) throw invalid("archived", "This incident is archived. Unarchive it first.");
}

async function names(d: Deps, ids: (string | null)[]): Promise<Map<string, string>> {
  const uniq = [...new Set(ids.filter((x): x is string => !!x))];
  const found = uniq.length ? await d.users.getMany(uniq) : [];
  return new Map(found.map((u) => [u.id, u.displayName]));
}
const who = (m: Map<string, string>, id: string | null) => (id === null ? null : { id, displayName: m.get(id) ?? "Unknown user" });

/** A user-chosen time must lie in [declared_at, now + skew] (REQ-4, A-2). */
function resolveOccurredAt(d: Deps, inc: IncidentHeader, occurredAt: string | undefined): Date {
  const now = d.clock();
  if (occurredAt === undefined) return now;
  const t = new Date(occurredAt);
  if (t.getTime() > now.getTime() + SKEW_MS) throw invalid("occurred_in_future", "The time cannot be in the future.", { occurredAt: "Must not be in the future." });
  if (t.getTime() < inc.declaredAt.getTime()) throw invalid("occurred_before_declared", "The time cannot be before the incident was declared.", { occurredAt: "Must not be before the incident was declared." });
  return t;
}

// ---------- views ----------

const toEntryView = (e: TimelineEntry, m: Map<string, string>, correctedBy: string[]) => ({
  id: e.id, seq: e.seq, kind: e.kind, eventType: e.eventType, actor: who(m, e.actorId),
  occurredAt: e.occurredAt.toISOString(), recordedAt: e.recordedAt.toISOString(), body: e.body,
  correctsEntryId: e.correctsEntryId, correctedBy,
});
export type EntryView = ReturnType<typeof toEntryView>;

const toUpdateView = (u: StatusUpdate, m: Map<string, string>) => ({
  id: u.id, seq: u.seq, message: u.message, status: u.statusSnapshot, postedAt: u.postedAt.toISOString(),
  author: { displayName: m.get(u.actorId) ?? "Unknown user" }, // display name only (REQ-7: no internal ids)
});

// ---------- cursor ----------

export const encodeCursor = (c: Cursor) => Buffer.from(JSON.stringify({ o: c.occurredAt.toISOString(), s: c.seq })).toString("base64url");
export function decodeCursor(raw: string): Cursor {
  try {
    const j = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as { o?: unknown; s?: unknown };
    const o = new Date(String(j.o));
    if (typeof j.s === "number" && Number.isInteger(j.s) && !Number.isNaN(o.getTime())) return { occurredAt: o, seq: j.s };
  } catch { /* fall through */ }
  throw badRequest("Invalid cursor.", { cursor: "Invalid cursor." });
}

// ---------- reads ----------

/**
 * Ordered by (occurred_at, seq) (REQ-12). `since` filters by seq so a poller never misses a backdated entry (REQ-14).
 * `maxSeq` is read BEFORE the page: an entry committed in between is returned twice at worst (clients dedupe by id), never missed.
 * When paging, use the `maxSeq` of the FIRST page as the next `since`.
 */
export async function listTimeline(d: Deps, publicId: string, o: { since: number; limit: number; cursor?: string }) {
  const inc = await incidentOr404(d, publicId);
  const limit = Math.min(Math.max(o.limit, 1), PAGE_MAX);
  const after = o.cursor ? decodeCursor(o.cursor) : null;
  const maxSeq = await d.store.maxSeq(inc.id);
  const rows = await d.store.listEntries(inc.id, { since: o.since, after, limit: limit + 1 });
  const page = rows.slice(0, limit);
  const corr = await d.store.correctionsOf(page.map((e) => e.id));
  const m = await names(d, page.map((e) => e.actorId));
  const items = page.map((e) => toEntryView(e, m, corr.filter((c) => c.targetId === e.id).map((c) => c.correctionId)));
  const last = page.at(-1);
  return { items, nextCursor: rows.length > limit && last ? encodeCursor({ occurredAt: last.occurredAt, seq: last.seq }) : null, maxSeq };
}

/** Visible to every role: message, status, time and author name only (REQ-7). */
export async function listUpdates(d: Deps, publicId: string, since: number) {
  const inc = await incidentOr404(d, publicId);
  const rows = await d.store.listStatusUpdates(inc.id, since, UPDATES_MAX);
  const m = await names(d, rows.map((u) => u.actorId));
  return { items: rows.map((u) => toUpdateView(u, m)), maxSeq: rows.reduce((a, u) => Math.max(a, u.seq), since) };
}

// ---------- writes ----------

export function addNote(d: Deps, actor: CurrentUser, publicId: string, i: { body: string; occurredAt?: string }) {
  return timed(d, "note", actor, publicId, async () => {
    const inc = await incidentOr404(d, publicId);
    assertWritable(inc);
    const occurredAt = resolveOccurredAt(d, inc, i.occurredAt);
    const e = await d.store.insertEntry({
      id: randomUUID(), incidentId: inc.id, kind: "note", eventType: null, actorId: actor.id, occurredAt, recordedAt: d.clock(),
      body: i.body, payload: null, correctsEntryId: null, sourceEventId: null,
    });
    return toEntryView(e!, new Map([[actor.id, actor.displayName]]), []);
  });
}

export function addCorrection(d: Deps, actor: CurrentUser, publicId: string, entryId: string, i: { body: string; occurredAt?: string }) {
  return timed(d, "correction", actor, publicId, async () => {
    const inc = await incidentOr404(d, publicId);
    assertWritable(inc);
    const target = await d.store.getEntry(entryId);
    // Same answer for "missing" and "belongs to another incident": no cross-incident probing.
    if (!target || target.incidentId !== inc.id) throw notFound("Entry not found");
    const occurredAt = resolveOccurredAt(d, inc, i.occurredAt);
    const e = await d.store.insertEntry({
      id: randomUUID(), incidentId: inc.id, kind: "correction", eventType: null, actorId: actor.id, occurredAt, recordedAt: d.clock(),
      body: i.body, payload: null, correctsEntryId: target.id, sourceEventId: null,
    });
    return toEntryView(e!, new Map([[actor.id, actor.displayName]]), []);
  });
}

/**
 * REQ-6/8: status_update, its system timeline entry and the outbox row commit in ONE transaction.
 * Slack (the consumer) runs later from the outbox, so its failure can never fail or roll back this post.
 * The incident status is only SNAPSHOTTED here, never changed (A-3, ADR-6).
 */
export function postUpdate(d: Deps, actor: CurrentUser, publicId: string, message: string) {
  return timed(d, "status_update", actor, publicId, async () => {
    const inc = await incidentOr404(d, publicId);
    assertWritable(inc);
    const at = d.clock();
    const label = STATUS_LABEL[inc.status] ?? inc.status;
    const u = await d.store.transaction(async (tx) => {
      const entry = await tx.insertEntry({
        id: randomUUID(), incidentId: inc.id, kind: "system", eventType: "status_update.posted", actorId: actor.id,
        occurredAt: at, recordedAt: at, body: `Status update posted [${label}]: ${message}`.slice(0, 4000),
        payload: { status: inc.status }, correctsEntryId: null, sourceEventId: null,
      });
      const update = await tx.insertStatusUpdate({
        id: randomUUID(), incidentId: inc.id, actorId: actor.id, postedAt: at, statusSnapshot: inc.status, message, entryId: entry!.id,
      });
      const event: StatusUpdatePosted = {
        eventId: randomUUID(), type: "incident.status_update_posted", incidentId: inc.id, actorId: actor.id, at: at.toISOString(),
        payload: { publicId: inc.publicId, updateId: update.id, status: inc.status, message },
      };
      await tx.insertOutbox({ eventId: event.eventId, eventType: event.type, incidentId: inc.id, payload: event, createdAt: at, nextAttemptAt: at });
      return update;
    });
    return toUpdateView(u, new Map([[actor.id, actor.displayName]]));
  });
}

// ---------- export ----------

export async function exportMarkdown(d: Deps, publicId: string, include: { timeline: boolean; updates: boolean }) {
  const inc = await incidentOr404(d, publicId);
  const services = (await d.incidents.getIncidentServices(inc.id)).map((s) => s.name).sort();
  const rows: TimelineEntry[] = [];
  if (include.timeline) {
    let after: Cursor | null = null;
    for (;;) {
      const page: TimelineEntry[] = await d.store.listEntries(inc.id, { since: 0, after, limit: 1000 });
      rows.push(...page);
      if (page.length < 1000) break;
      const last = page[page.length - 1]!;
      after = { occurredAt: last.occurredAt, seq: last.seq };
    }
  }
  const updates = include.updates ? (await d.store.listStatusUpdates(inc.id, 0, EXPORT_MAX)).reverse() : [];
  const m = await names(d, [...rows.map((e) => e.actorId), ...updates.map((u) => u.actorId)]);
  const seqOf = new Map(rows.map((e) => [e.id, e.seq]));
  const correctedBy = new Map<string, number[]>();
  for (const e of rows) if (e.correctsEntryId) correctedBy.set(e.correctsEntryId, [...(correctedBy.get(e.correctsEntryId) ?? []), e.seq]);
  const entries: ExportEntry[] = rows.map((e) => ({
    seq: e.seq, kind: e.kind, occurredAt: e.occurredAt, recordedAt: e.recordedAt, actor: e.actorId ? (m.get(e.actorId) ?? "Unknown user") : "System",
    body: e.body, correctsSeq: e.correctsEntryId ? (seqOf.get(e.correctsEntryId) ?? null) : null, correctedBySeqs: correctedBy.get(e.id) ?? [],
  }));
  const ups: ExportUpdate[] = updates.map((u) => ({
    postedAt: u.postedAt, actor: m.get(u.actorId) ?? "Unknown user", status: STATUS_LABEL[u.statusSnapshot] ?? u.statusSnapshot, message: u.message,
  }));
  return renderMarkdown(
    { publicId: inc.publicId, title: inc.title, severity: inc.severity, status: STATUS_LABEL[inc.status] ?? inc.status, services, declaredAt: inc.declaredAt, resolvedAt: inc.resolvedAt },
    include.timeline ? entries : null, include.updates ? ups : null,
  );
}
