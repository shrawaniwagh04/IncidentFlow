export const KINDS = ["system", "note", "correction"] as const;
export type Kind = (typeof KINDS)[number];

export interface TimelineEntry {
  id: string;
  seq: number;
  incidentId: number;
  kind: Kind;
  eventType: string | null;
  actorId: string | null;
  occurredAt: Date;
  recordedAt: Date;
  body: string;
  payload: unknown;
  correctsEntryId: string | null;
  sourceEventId: string | null;
}
export type NewEntry = Omit<TimelineEntry, "seq">;

export interface StatusUpdate {
  id: string;
  seq: number;
  incidentId: number;
  actorId: string;
  postedAt: Date;
  statusSnapshot: string;
  message: string;
  entryId: string;
}
export type NewStatusUpdate = Omit<StatusUpdate, "seq">;

/** Event envelope shared by every producer (CLAUDE.md): consumers are idempotent by eventId. */
export interface DomainEvent {
  eventId: string;
  type: string;
  incidentId: number;
  actorId?: string | null;
  at: string;
  payload: unknown;
}

/** Event produced here: `incident.status_update_posted` (design.md "Events"). */
export interface StatusUpdatePosted {
  eventId: string;
  type: "incident.status_update_posted";
  incidentId: number;
  actorId: string;
  at: string;
  payload: { publicId: string; updateId: string; status: string; message: string };
}

export interface OutboxRow {
  id: number;
  eventId: string;
  eventType: string;
  incidentId: number;
  payload: StatusUpdatePosted;
  createdAt: Date;
  deliveredAt: Date | null;
  attempts: number;
  nextAttemptAt: Date;
}

export interface DeadLetter { at: Date; event: unknown; error: string }

/** What this module reads from incident-lifecycle (a structural subset of its Store). */
export interface IncidentHeader {
  id: number;
  publicId: string;
  title: string;
  severity: string;
  status: string;
  declaredAt: Date;
  resolvedAt: Date | null;
  archivedAt: Date | null;
}
export interface IncidentReader {
  getIncidentByPublicId(publicId: string): Promise<IncidentHeader | null>;
  getIncidentById(id: number): Promise<IncidentHeader | null>;
  getIncidentServices(incidentId: number): Promise<{ name: string }[]>;
}
