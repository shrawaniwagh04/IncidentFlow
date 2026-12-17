export interface IncidentRef { id: number; publicId: string; commanderId: string; archivedAt: Date | null }

export interface ResponderRow {
  id: string;
  incidentId: number;
  userId: string;
  label: string | null;
  addedBy: string;
  addedAt: Date;
  removedBy: string | null;
  removedAt: Date | null;
}

export const ROLE_CHANGE_TYPES = ["commander_changed", "responder_added", "responder_removed", "label_changed"] as const;
export type RoleChangeType = (typeof ROLE_CHANGE_TYPES)[number];

export interface RoleChange {
  id: string;
  incidentId: number;
  actorId: string;
  at: Date;
  type: RoleChangeType;
  subjectUserId: string;
  before: unknown;
  after: unknown;
  note: string | null;
}

export const ROLE_EVENT_TYPES = [
  "incident.commander_changed", "incident.responder_added", "incident.responder_removed", "incident.responder_label_changed",
] as const;
export type RoleEventType = (typeof ROLE_EVENT_TYPES)[number];

export const MAX_LABEL = 40;
export const MAX_NOTE = 500;
