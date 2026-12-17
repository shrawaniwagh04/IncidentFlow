import type { SeverityKey, Status } from "../incident-lifecycle/types.js";

export const SORT_FIELDS = ["declared_at", "severity", "status"] as const;
export type SortField = (typeof SORT_FIELDS)[number];

/** Dashboard "recent resolved" window and cap (spec A-2; constants, not config). */
export const RECENT_RESOLVED_DAYS = 7;
export const RECENT_RESOLVED_MAX = 20;
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100; // decided 2026-12-17 (Q-4)
export const MAX_SEARCH_LENGTH = 100;

/** Status order for sorting by status: the order of the lifecycle workflow. */
export const STATUS_RANK: Record<Status, number> = { investigating: 1, identified: 2, mitigating: 3, monitoring: 4, resolved: 5 };

export interface ListFilter {
  status?: Status[];
  severity?: SeverityKey[];
  serviceIds?: number[];
  commanderId?: string;
  from?: Date;
  to?: Date;
  /** Already trimmed and length-checked. */
  q?: string;
  includeArchived: boolean;
  sort: { field: SortField; desc: boolean };
  page: number;
  pageSize: number;
}

/** One incident as the read model sees it (lifecycle columns only). */
export interface RowData {
  id: number;
  publicId: string;
  title: string;
  severity: SeverityKey;
  status: Status;
  commanderId: string;
  declaredAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
  archivedAt: Date | null;
  version: number;
}

export interface Svc { id: number; name: string }

export interface IncidentRow {
  publicId: string;
  title: string;
  severity: SeverityKey;
  severityLabel: string;
  status: Status;
  services: Svc[];
  commander: { id: string; name: string };
  declaredAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  archived: boolean;
}

export interface DashboardData {
  active: RowData[];
  resolvedRecent: RowData[];
  counts: Record<SeverityKey, number>;
}

export interface VersionToken { version: number; updatedAt: Date; archivedAt: Date | null }
