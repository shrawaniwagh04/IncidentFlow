import { z } from "zod";
import { SEVERITY_KEYS, STATUSES, type SeverityKey, type Status } from "../incident-lifecycle/types.js";
import { badRequest, forbidden } from "./errors.js";
import {
  DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, MAX_SEARCH_LENGTH, SORT_FIELDS, type ListFilter, type SortField,
} from "./types.js";

type Query = Record<string, unknown>;
const MAX_PAGE = 10_000;

/** Reads `name`, `name[]` or a comma-separated value; each may repeat. */
function multi(q: Query, name: string): string[] {
  const raw = [q[name], q[`${name}[]`]].flat().filter((v): v is string => typeof v === "string");
  return raw.flatMap((v) => v.split(",")).map((v) => v.trim()).filter(Boolean);
}
const single = (q: Query, name: string): string | undefined => (typeof q[name] === "string" ? (q[name] as string).trim() || undefined : undefined);

function parseDate(value: string, endOfDay: boolean): Date | null {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const d = new Date(dateOnly ? `${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z` : value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Validates the list query (REQ-3..6, TC-7, TC-11). Every problem is reported at once as 400 `fields`.
 * `me` resolves `ic=me`; archived incidents are an Admin-only option (REQ-6, TC-15): a non-Admin asking for them gets 403.
 */
export function parseListQuery(q: Query, me: { id: string; role: string }): ListFilter {
  const fields: Record<string, string> = {};
  const oneOf = <T extends string>(name: string, allowed: readonly T[]): T[] | undefined => {
    const vals = multi(q, name);
    const bad = vals.find((v) => !(allowed as readonly string[]).includes(v));
    if (bad !== undefined) fields[name] = `"${bad.slice(0, 30)}" is not valid. Use: ${allowed.join(", ")}.`;
    return vals.length ? (vals as T[]) : undefined;
  };
  const status = oneOf<Status>("status", STATUSES);
  const severity = oneOf<SeverityKey>("severity", SEVERITY_KEYS);

  let serviceIds: number[] | undefined;
  const svc = multi(q, "service");
  if (svc.length) {
    if (svc.every((s) => /^\d{1,9}$/.test(s) && Number(s) > 0)) serviceIds = svc.map(Number);
    else fields.service = "Service must be a list of service ids.";
  }

  let commanderId: string | undefined;
  const ic = single(q, "ic");
  if (ic) {
    if (ic === "me") commanderId = me.id;
    else if (z.uuid().safeParse(ic).success) commanderId = ic;
    else fields.ic = "ic must be a user id or \"me\".";
  }

  let from: Date | undefined;
  let to: Date | undefined;
  const f = single(q, "from");
  const t = single(q, "to");
  if (f) { const d = parseDate(f, false); if (d) from = d; else fields.from = "from must be a date (YYYY-MM-DD) or an ISO time."; }
  if (t) { const d = parseDate(t, true); if (d) to = d; else fields.to = "to must be a date (YYYY-MM-DD) or an ISO time."; }
  if (from && to && from > to) fields.to = "to must not be before from.";

  const qs = single(q, "q");
  if (qs && qs.length > MAX_SEARCH_LENGTH) fields.q = `Search text can be at most ${MAX_SEARCH_LENGTH} characters.`;

  const sortRaw = single(q, "sort") ?? "-declared_at"; // default newest first (spec A-5)
  const desc = sortRaw.startsWith("-");
  const field = desc ? sortRaw.slice(1) : sortRaw;
  if (!(SORT_FIELDS as readonly string[]).includes(field)) fields.sort = `sort must be one of ${SORT_FIELDS.join(", ")} (prefix with - for descending).`;

  const int = (name: string, def: number, min: number, max: number) => {
    const v = single(q, name);
    if (v === undefined) return def;
    if (!/^\d{1,9}$/.test(v) || Number(v) < min || Number(v) > max) { fields[name] = `${name} must be a whole number from ${min} to ${max}.`; return def; }
    return Number(v);
  };
  const page = int("page", 1, 1, MAX_PAGE) // a bounded OFFSET;
  const pageSize = int("pageSize", DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE);

  const arch = single(q, "includeArchived");
  if (arch !== undefined && arch !== "true" && arch !== "false") fields.includeArchived = "includeArchived must be true or false.";

  if (Object.keys(fields).length) throw badRequest("Some filters are invalid.", fields);
  if (arch === "true" && me.role !== "admin") throw forbidden("Only an Admin can include archived incidents.");

  return {
    status, severity, serviceIds, commanderId, from, to, q: qs,
    includeArchived: arch === "true", sort: { field: field as SortField, desc }, page, pageSize,
  };
}
