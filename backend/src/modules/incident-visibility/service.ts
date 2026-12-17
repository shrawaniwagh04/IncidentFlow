import { createHash } from "node:crypto";
import type { CurrentUser } from "../access-control/index.js";
import type { Logger } from "../access-control/scrub.js";
import { notFound } from "./errors.js";
import type { VisibilityMetrics } from "./metrics.js";
import type { VisibilityStore } from "./store.js";
import { RECENT_RESOLVED_DAYS, RECENT_RESOLVED_MAX, type IncidentRow, type ListFilter, type RowData } from "./types.js";

export interface UserDirectory { getMany(ids: string[]): Promise<CurrentUser[]> }

export interface Deps {
  store: VisibilityStore;
  clock: () => Date;
  log: Logger;
  users: UserDirectory;
  metrics: VisibilityMetrics;
}

const DAY_MS = 86_400_000;

/** Weak ETag over the payload, so a poll with nothing changed costs one query and no body (REQ-9, REQ-12). */
export function etagOf(payload: unknown): string {
  return `W/"${createHash("sha1").update(JSON.stringify(payload)).digest("hex").slice(0, 20)}"`;
}

/** Adds services, IC name and severity text to a page of rows with three batched lookups (no per-row queries). */
async function toRows(d: Deps, rows: RowData[]): Promise<IncidentRow[]> {
  const [services, sev, people] = await Promise.all([
    d.store.servicesFor(rows.map((r) => r.id)),
    d.store.severityDescriptions(),
    d.users.getMany([...new Set(rows.map((r) => r.commanderId))]),
  ]);
  const name = (id: string) => people.find((p) => p.id === id)?.displayName ?? "Unknown user";
  return rows.map((r) => ({
    publicId: r.publicId, title: r.title, severity: r.severity, severityLabel: sev[r.severity] ?? r.severity, status: r.status,
    services: services.get(r.id) ?? [], commander: { id: r.commanderId, name: name(r.commanderId) },
    declaredAt: r.declaredAt.toISOString(), updatedAt: r.updatedAt.toISOString(), resolvedAt: r.resolvedAt?.toISOString() ?? null,
    archived: r.archivedAt !== null,
  }));
}

/** Runs a read, times it and writes one structured log line (endpoint, filter hash, latency, count; no user text). */
async function timed<T extends { body: unknown; count: number }>(d: Deps, endpoint: string, filterKey: string, fn: () => Promise<T>) {
  const t0 = performance.now();
  const out = await fn();
  const ms = performance.now() - t0;
  d.metrics.record(endpoint, ms);
  d.log("visibility_read", {
    endpoint, filter: createHash("sha1").update(filterKey).digest("hex").slice(0, 8), latencyMs: Math.round(ms), count: out.count,
  });
  return out;
}

export function dashboard(d: Deps) {
  return timed(d, "dashboard", "", async () => {
    const now = d.clock();
    const since = new Date(now.getTime() - RECENT_RESOLVED_DAYS * DAY_MS);
    const data = await d.store.dashboard(since, RECENT_RESOLVED_MAX);
    const [active, resolvedRecent] = await Promise.all([toRows(d, data.active), toRows(d, data.resolvedRecent)]);
    const body = { active, resolvedRecent, counts: data.counts };
    // generatedAt is outside the ETag basis, otherwise every poll would look changed.
    return { body: { ...body, generatedAt: now.toISOString() }, etag: etagOf(body), count: active.length + resolvedRecent.length };
  });
}

export function list(d: Deps, f: ListFilter) {
  return timed(d, "list", JSON.stringify(f, (_k, v) => (v instanceof Date ? v.toISOString() : v)), async () => {
    const { rows, total } = await d.store.list(f);
    const body = { items: await toRows(d, rows), page: f.page, pageSize: f.pageSize, total };
    return { body, etag: etagOf(body), count: rows.length };
  });
}

export async function version(d: Deps, publicId: string) {
  const t0 = performance.now();
  const v = await d.store.getVersion(publicId);
  if (!v) throw notFound("Incident not found");
  const body = { version: v.version, updatedAt: v.updatedAt.toISOString(), archived: v.archivedAt !== null };
  d.metrics.record("version", performance.now() - t0);
  return { body, etag: etagOf(body) };
}
