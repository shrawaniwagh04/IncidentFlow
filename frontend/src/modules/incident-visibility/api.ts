import { ApiError } from "../access-control/api";
import type { SeverityKey, Status } from "../incident-lifecycle/api";

export { ApiError };
export type { SeverityKey, Status };

export interface IncidentRow {
  publicId: string; title: string; severity: SeverityKey; severityLabel: string; status: Status;
  services: { id: number; name: string }[]; commander: { id: string; name: string };
  declaredAt: string; updatedAt: string; resolvedAt: string | null; archived: boolean;
}
export interface Dashboard {
  active: IncidentRow[]; resolvedRecent: IncidentRow[]; counts: Record<SeverityKey, number>; generatedAt: string;
}
export interface IncidentList { items: IncidentRow[]; page: number; pageSize: number; total: number }

export type Fetched<T> = { kind: "ok"; data: T; etag: string | null } | { kind: "unchanged" };

/**
 * GET under /api with `If-None-Match` set by hand. Setting the header ourselves makes the browser pass a 304 through
 * instead of silently replaying its cache, so the caller can skip re-rendering when nothing changed (REQ-9, REQ-12).
 * Network failures reject with a TypeError (the offline case); HTTP failures reject with ApiError.
 */
export async function conditionalGet<T>(path: string, etag: string | null, signal?: AbortSignal): Promise<Fetched<T>> {
  const res = await fetch(`/api${path}`, {
    method: "GET", credentials: "same-origin", signal,
    headers: { Accept: "application/json", ...(etag ? { "If-None-Match": etag } : {}) },
  });
  if (res.status === 304) return { kind: "unchanged" };
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.code ?? "error", data.message ?? "Something went wrong.", data.fields);
  return { kind: "ok", data: data as T, etag: res.headers.get("ETag") };
}

/** Plain-language message for a failed read (REQ-15). Never shows raw server text for 5xx. */
export function describeError(e: unknown, what: string): string {
  if (e instanceof ApiError) {
    if (e.status === 401) return "Your session has ended. Sign in again.";
    if (e.status === 403) return `You do not have access to ${what}.`;
    if (e.status === 404) return `${what[0]!.toUpperCase()}${what.slice(1)} was not found.`;
    if (e.status === 400) return e.message;
  }
  return `Couldn't load ${what}.`;
}
