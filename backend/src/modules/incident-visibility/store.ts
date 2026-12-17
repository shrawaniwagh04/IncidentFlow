import type { SeverityKey } from "../incident-lifecycle/types.js";
import type { DashboardData, ListFilter, RowData, Svc, VersionToken } from "./types.js";

/**
 * Read-only persistence port (the module writes nothing). Knex/PostgreSQL in production, in-memory in tests.
 * The store holds query mechanics only; validation and authorisation live in the service.
 */
export interface VisibilityStore {
  /** Active = not resolved, not archived; sorted severity, then oldest declared first (REQ-1). */
  dashboard(since: Date, resolvedMax: number): Promise<DashboardData>;
  list(f: ListFilter): Promise<{ rows: RowData[]; total: number }>;
  /** Services per incident id (one query for a whole page; no per-row lookups). */
  servicesFor(incidentIds: number[]): Promise<Map<number, Svc[]>>;
  severityDescriptions(): Promise<Record<SeverityKey, string>>;
  getVersion(publicId: string): Promise<VersionToken | null>;
}
