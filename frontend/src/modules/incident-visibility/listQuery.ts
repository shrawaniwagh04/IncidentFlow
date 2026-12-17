import { SEVERITY_KEYS, STATUSES } from "../incident-lifecycle/api";
import type { SeverityKey, Status } from "./api";

export const SORTS = ["declared_at", "severity", "status"] as const;
export type SortField = (typeof SORTS)[number];

/** The whole list view state. It lives in the URL, so a view can be shared and survives a reload (REQ-5). */
export interface ListQuery {
  status: Status[]; severity: SeverityKey[]; service: number[]; ic: string; from: string; to: string; q: string;
  sort: string; page: number; includeArchived: boolean;
}
export const DEFAULT_SORT = "-declared_at";
export const emptyQuery = (): ListQuery => ({
  status: [], severity: [], service: [], ic: "", from: "", to: "", q: "", sort: DEFAULT_SORT, page: 1, includeArchived: false,
});

const csv = (v: string | null) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []);

/** URL -> state. Unknown or malformed values are dropped rather than sent to the API. */
export function parseQuery(p: URLSearchParams): ListQuery {
  const sortRaw = p.get("sort") ?? DEFAULT_SORT;
  const field = sortRaw.replace(/^-/, "");
  const page = Number(p.get("page") ?? 1);
  return {
    status: csv(p.get("status")).filter((s): s is Status => (STATUSES as readonly string[]).includes(s)),
    severity: csv(p.get("severity")).filter((s): s is SeverityKey => (SEVERITY_KEYS as readonly string[]).includes(s)),
    service: csv(p.get("service")).filter((s) => /^\d+$/.test(s)).map(Number),
    ic: p.get("ic") ?? "", from: /^\d{4}-\d{2}-\d{2}$/.test(p.get("from") ?? "") ? p.get("from")! : "",
    to: /^\d{4}-\d{2}-\d{2}$/.test(p.get("to") ?? "") ? p.get("to")! : "", q: (p.get("q") ?? "").slice(0, 100),
    sort: (SORTS as readonly string[]).includes(field) ? sortRaw : DEFAULT_SORT,
    page: Number.isInteger(page) && page >= 1 ? page : 1, includeArchived: p.get("includeArchived") === "true",
  };
}

/** State -> URL/API params. Defaults are omitted so URLs stay short; the same codec feeds the API call. */
export function toParams(q: ListQuery): URLSearchParams {
  const p = new URLSearchParams();
  if (q.status.length) p.set("status", q.status.join(","));
  if (q.severity.length) p.set("severity", q.severity.join(","));
  if (q.service.length) p.set("service", q.service.join(","));
  if (q.ic) p.set("ic", q.ic);
  if (q.from) p.set("from", q.from);
  if (q.to) p.set("to", q.to);
  if (q.q.trim()) p.set("q", q.q.trim());
  if (q.sort !== DEFAULT_SORT) p.set("sort", q.sort);
  if (q.page > 1) p.set("page", String(q.page));
  if (q.includeArchived) p.set("includeArchived", "true");
  return p;
}

/** Number of active filters (not sort or page): shown as "Filters (n)". */
export const filterCount = (q: ListQuery) =>
  q.status.length + q.severity.length + q.service.length + (q.ic ? 1 : 0) + (q.from ? 1 : 0) + (q.to ? 1 : 0) + (q.q.trim() ? 1 : 0) + (q.includeArchived ? 1 : 0);
