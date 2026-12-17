import type {
  CatalogAudit, Incident, IncidentChange, IncidentPatch, NewIncident, OutboxRow, Service, Severity, SeverityKey,
} from "./types.js";

export class DuplicateServiceError extends Error {}

/**
 * Persistence port: Knex/PostgreSQL in production, in-memory in unit tests.
 * Services hold all rules; the store holds none. Every write path runs in `transaction`.
 */
export interface Store {
  transaction<T>(fn: (tx: Store) => Promise<T>): Promise<T>;

  listSeverities(): Promise<Severity[]>;
  updateSeverity(key: SeverityKey, description: string, by: string, at: Date): Promise<Severity | null>;

  listServices(active?: boolean): Promise<Service[]>;
  getServices(ids: number[]): Promise<Service[]>;
  /** Throws DuplicateServiceError (case-insensitive name). */
  insertService(name: string, at: Date): Promise<Service>;
  /** Throws DuplicateServiceError. Returns null when the service does not exist. */
  updateService(id: number, patch: { name?: string; active?: boolean }): Promise<Service | null>;
  insertCatalogAudit(e: CatalogAudit): Promise<void>;
  listCatalogAudit(): Promise<CatalogAudit[]>;

  /** Allocates the id from a sequence; `publicId` = INC-<id>. Never reused. */
  insertIncident(i: NewIncident, serviceIds: number[], at: Date): Promise<Incident>;
  getIncidentByPublicId(publicId: string): Promise<Incident | null>;
  getIncidentById(id: number): Promise<Incident | null>;
  getIncidentServices(incidentId: number): Promise<Service[]>;
  /** Optimistic update: returns null if `expectedVersion` is stale. Bumps version. */
  updateIncident(id: number, patch: IncidentPatch, expectedVersion: number, at: Date): Promise<Incident | null>;
  setIncidentServices(incidentId: number, serviceIds: number[]): Promise<void>;

  insertChange(c: IncidentChange): Promise<void>;
  listChanges(incidentId: number): Promise<IncidentChange[]>;
  lastChange(incidentId: number): Promise<IncidentChange | null>;

  insertOutbox(e: Omit<OutboxRow, "id" | "deliveredAt" | "attempts">): Promise<void>;
  /**
   * Locks undelivered rows that are due AND are the earliest undelivered row of their incident
   * (so per-incident order is preserved even across retries). SKIP LOCKED inside the transaction.
   */
  claimOutbox(limit: number, now: Date): Promise<OutboxRow[]>;
  markOutbox(id: number, delivered: boolean, at: Date, nextAttemptAt: Date): Promise<void>;
  outboxStats(now: Date): Promise<{ pending: number; oldestAgeMs: number }>;
}
