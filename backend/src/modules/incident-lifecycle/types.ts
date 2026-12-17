export const STATUSES = ["investigating", "identified", "mitigating", "monitoring", "resolved"] as const;
export type Status = (typeof STATUSES)[number];
export const SEVERITY_KEYS = ["SEV1", "SEV2", "SEV3", "SEV4"] as const;
export type SeverityKey = (typeof SEVERITY_KEYS)[number];

export interface Severity { key: SeverityKey; description: string; updatedBy: string | null; updatedAt: Date }
export interface Service { id: number; name: string; active: boolean; createdAt: Date }

export interface Incident {
  id: number;
  publicId: string; // INC-<id>
  title: string;
  description: string;
  severity: SeverityKey;
  status: Status;
  resolutionSummary: string | null;
  commanderId: string;
  declaredBy: string;
  declaredAt: Date;
  resolvedAt: Date | null;
  archivedAt: Date | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}
export type NewIncident = Omit<Incident, "id" | "publicId" | "version" | "createdAt" | "updatedAt" | "resolvedAt" | "archivedAt" | "resolutionSummary">;
export type IncidentPatch = Partial<
  Pick<Incident, "title" | "description" | "severity" | "status" | "resolutionSummary" | "resolvedAt" | "archivedAt">
>;

export const CHANGE_TYPES = ["declared", "severity", "status", "edit", "resolve", "reopen", "archive", "unarchive"] as const;
export type ChangeType = (typeof CHANGE_TYPES)[number];
export interface IncidentChange {
  id: string;
  incidentId: number;
  actorId: string;
  at: Date;
  type: ChangeType;
  before: unknown;
  after: unknown;
  reason: string | null;
}

export interface CatalogAudit {
  id: string;
  at: Date;
  actorId: string;
  subject: "service" | "severity";
  subjectId: string;
  action: string;
  before: unknown;
  after: unknown;
}

export const EVENT_TYPES = [
  "incident.declared", "incident.severity_changed", "incident.status_changed", "incident.resolved",
  "incident.reopened", "incident.edited", "incident.archived", "incident.unarchived",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** Event envelope shared with consumers (CLAUDE.md: {eventId, type, incidentId, actorId?, at, payload}). */
export interface IncidentEvent {
  eventId: string;
  type: EventType;
  incidentId: number;
  actorId: string | null;
  at: string;
  payload: { publicId: string; before: unknown; after: unknown; reason: string | null };
}

export interface OutboxRow {
  id: number; // monotonically increasing: per-incident order
  eventId: string;
  eventType: EventType;
  incidentId: number;
  payload: IncidentEvent;
  createdAt: Date;
  deliveredAt: Date | null;
  attempts: number;
  nextAttemptAt: Date;
}
