import type { OutboxRow } from "../incident-lifecycle/types.js";
import type { IncidentRef, ResponderRow, RoleChange } from "./types.js";

export class DuplicateResponderError extends Error {}

/**
 * Persistence port for incident-roles. Rules live in the service. Every write path runs in `transaction`,
 * and the outbox row goes through the same transaction as the write (design: events after commit).
 */
export interface RolesStore {
  transaction<T>(fn: (tx: RolesStore) => Promise<T>): Promise<T>;

  getIncident(publicId: string): Promise<IncidentRef | null>;
  /** Row lock (SELECT ... FOR UPDATE). Only meaningful inside `transaction`. */
  lockIncident(id: number): Promise<IncidentRef | null>;
  /** The ONLY write to incident.commander_id after declaration (REQ-1, 9). Does not touch `version`. */
  setCommander(id: number, userId: string): Promise<void>;

  listActiveResponders(incidentId: number): Promise<ResponderRow[]>;
  getActiveResponder(incidentId: number, userId: string): Promise<ResponderRow | null>;
  /** Throws DuplicateResponderError when the user already has an active row. */
  insertResponder(r: ResponderRow): Promise<void>;
  closeResponder(incidentId: number, userId: string, by: string, at: Date): Promise<boolean>;
  setLabel(incidentId: number, userId: string, label: string | null): Promise<void>;

  insertRoleChange(c: RoleChange): Promise<void>;
  listRoleChanges(incidentId: number): Promise<RoleChange[]>;

  /** Writes to lifecycle's outbox in the same transaction. */
  insertOutbox(e: Omit<OutboxRow, "id" | "deliveredAt" | "attempts">): Promise<void>;
}
