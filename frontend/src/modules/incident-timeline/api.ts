export { api, ApiError } from "../access-control/api";

export interface Person { id: string; displayName: string }
export interface TimelineEntry {
  id: string; seq: number; kind: "system" | "note" | "correction"; eventType: string | null; actor: Person | null;
  occurredAt: string; recordedAt: string; body: string; correctsEntryId: string | null; correctedBy: string[];
}
export interface TimelinePage { items: TimelineEntry[]; nextCursor: string | null; maxSeq: number }
export interface StatusUpdate { id: string; seq: number; message: string; status: string; postedAt: string; author: { displayName: string } }
export interface UpdatesPage { items: StatusUpdate[]; maxSeq: number }

export const STATUS_LABEL: Record<string, string> = {
  investigating: "Investigating", identified: "Identified", mitigating: "Mitigating", monitoring: "Monitoring", resolved: "Resolved",
};
/** Poll interval for live refresh (incident-visibility A-3: 10 s, within the 15 s target). */
export const POLL_MS = 10_000;

/** Merges polled entries into the list by id (a re-sent entry replaces itself, corrections update `correctedBy`) and keeps (occurredAt, seq) order. */
export function mergeEntries(existing: TimelineEntry[], incoming: TimelineEntry[]): TimelineEntry[] {
  const byId = new Map(existing.map((e) => [e.id, e]));
  for (const e of incoming) byId.set(e.id, e);
  // A new correction changes the ORIGINAL's `correctedBy`, but the server only sends the correction: link it here.
  for (const e of incoming) {
    const t = e.correctsEntryId ? byId.get(e.correctsEntryId) : undefined;
    if (t && !t.correctedBy.includes(e.id)) byId.set(t.id, { ...t, correctedBy: [...t.correctedBy, e.id] });
  }
  return [...byId.values()].sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || a.seq - b.seq);
}
