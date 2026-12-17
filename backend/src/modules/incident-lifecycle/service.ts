import { randomUUID } from "node:crypto";
import type { CurrentUser } from "../access-control/index.js";
import type { Logger } from "../access-control/scrub.js";
import { AppError, forbidden, invalid, notFound, StaleVersionError } from "./errors.js";
import type { Metrics } from "./metrics.js";
import { DuplicateServiceError, type Store } from "./store.js";
import type {
  ChangeType, Incident, IncidentChange, IncidentEvent, IncidentPatch, EventType, SeverityKey, Status,
} from "./types.js";

export interface UserDirectory {
  get(id: string): Promise<CurrentUser | null>;
  getMany(ids: string[]): Promise<CurrentUser[]>;
}

export interface Deps {
  store: Store;
  clock: () => Date;
  log: Logger;
  users: UserDirectory;
  metrics: Metrics;
}

const isAdmin = (u: CurrentUser) => u.role === "admin";
const NO_PERMISSION = "Only the IC or an Admin can change this.";

// ---------- helpers ----------

/** Times a write and logs one structured line per write (no secrets, only ids). */
async function audited<T>(d: Deps, action: string, actor: CurrentUser, publicId: string | null, fn: () => Promise<T>): Promise<T> {
  const t0 = performance.now();
  try {
    const out = await fn();
    const ms = performance.now() - t0;
    d.metrics.recordWrite(ms);
    d.log("incident_write", { publicId, actor: actor.id, action, outcome: "ok", latencyMs: Math.round(ms) });
    return out;
  } catch (e) {
    const stale = e instanceof StaleVersionError;
    if (stale) d.metrics.conflicts++; else d.metrics.failures++;
    d.log("incident_write", {
      publicId, actor: actor.id, action, outcome: stale ? "conflict" : "rejected",
      code: (e as { code?: string }).code, latencyMs: Math.round(performance.now() - t0),
    });
    throw e;
  }
}

async function emit(
  tx: Store, type: EventType, inc: Incident, actorId: string, at: Date,
  before: unknown, after: unknown, reason: string | null,
) {
  const eventId = randomUUID();
  const payload: IncidentEvent = {
    eventId, type, incidentId: inc.id, actorId, at: at.toISOString(), payload: { publicId: inc.publicId, before, after, reason },
  };
  await tx.insertOutbox({ eventId, eventType: type, incidentId: inc.id, payload, createdAt: at, nextAttemptAt: at });
}

async function record(
  tx: Store, inc: Incident, actorId: string, at: Date, type: ChangeType, event: EventType,
  before: unknown, after: unknown, reason: string | null,
) {
  const change: IncidentChange = { id: randomUUID(), incidentId: inc.id, actorId, at, type, before, after, reason };
  await tx.insertChange(change);
  await emit(tx, event, inc, actorId, at, before, after, reason);
}

export const canChange = (actor: CurrentUser, inc: Incident) => isAdmin(actor) || inc.commanderId === actor.id;

/** Contract for other modules (design.md "API / interfaces"). */
export async function isCommander(d: Pick<Deps, "store">, incidentId: number, userId: string): Promise<boolean> {
  const inc = await d.store.getIncidentById(incidentId);
  return !!inc && inc.commanderId === userId;
}

// ---------- read model ----------

export async function getIncidentView(d: Deps, publicId: string) {
  const inc = await d.store.getIncidentByPublicId(publicId);
  if (!inc) throw notFound("Incident not found");
  return toView(d, inc);
}

async function toView(d: Deps, inc: Incident) {
  const [services, severities, last] = await Promise.all([
    d.store.getIncidentServices(inc.id), d.store.listSeverities(), d.store.lastChange(inc.id),
  ]);
  const people = await d.users.getMany([inc.commanderId, inc.declaredBy, ...(last ? [last.actorId] : [])]);
  const name = (id: string) => people.find((p) => p.id === id)?.displayName ?? "Unknown user";
  const iso = (x: Date | null) => (x ? x.toISOString() : null);
  const sev = severities.find((s) => s.key === inc.severity);
  return {
    id: inc.id, publicId: inc.publicId, title: inc.title, description: inc.description,
    severity: { key: inc.severity, description: sev?.description ?? "" }, // description is a live lookup (Q-3)
    status: inc.status, resolutionSummary: inc.resolutionSummary,
    commander: { id: inc.commanderId, displayName: name(inc.commanderId) },
    declaredBy: { id: inc.declaredBy, displayName: name(inc.declaredBy) },
    declaredAt: iso(inc.declaredAt), resolvedAt: iso(inc.resolvedAt), archivedAt: iso(inc.archivedAt),
    version: inc.version, createdAt: iso(inc.createdAt), updatedAt: iso(inc.updatedAt),
    services: services.map((s) => ({ id: s.id, name: s.name, active: s.active })),
    lastChange: last ? { type: last.type, at: iso(last.at), actor: { id: last.actorId, displayName: name(last.actorId) } } : null,
  };
}
export type IncidentView = Awaited<ReturnType<typeof toView>>;

export async function listChanges(d: Deps, publicId: string) {
  const inc = await d.store.getIncidentByPublicId(publicId);
  if (!inc) throw notFound("Incident not found");
  const changes = await d.store.listChanges(inc.id);
  const people = await d.users.getMany(changes.map((c) => c.actorId));
  return changes.map((c) => ({
    id: c.id, type: c.type, at: c.at.toISOString(), reason: c.reason, before: c.before, after: c.after,
    actor: { id: c.actorId, displayName: people.find((p) => p.id === c.actorId)?.displayName ?? "Unknown user" },
  }));
}

// ---------- declare ----------

export interface DeclareInput { title: string; description: string; severity: SeverityKey; serviceIds: number[]; commanderId: string }

async function activeServices(store: Store, ids: number[], allowExisting: number[] = []) {
  const found = await store.getServices(ids);
  const bad = ids.filter((id) => {
    const s = found.find((f) => f.id === id);
    return !s || (!s.active && !allowExisting.includes(id));
  });
  if (bad.length) {
    throw invalid("invalid_service", "Pick services from the active catalog.", { serviceIds: "One or more services are unknown or inactive." });
  }
  return found;
}

export async function declare(d: Deps, actor: CurrentUser, input: DeclareInput) {
  return audited(d, "declare", actor, null, async () => {
    if (actor.role === "stakeholder") throw forbidden("Stakeholders cannot declare incidents.");
    if (input.commanderId === actor.id) {
      throw invalid("invalid_commander", "Pick an Incident Commander other than yourself.", { commanderId: "Must be a different user." });
    }
    const ic = await d.users.get(input.commanderId);
    if (!ic || ic.status !== "active" || ic.role === "stakeholder") {
      throw invalid("invalid_commander", "The Incident Commander must be an active Responder or Admin.", { commanderId: "Unknown, inactive or not a Responder/Admin." });
    }
    const serviceIds = [...new Set(input.serviceIds)];
    const at = d.clock();
    const inc = await d.store.transaction(async (tx) => {
      const services = await activeServices(tx, serviceIds);
      const created = await tx.insertIncident({
        title: input.title, description: input.description, severity: input.severity, status: "investigating",
        commanderId: ic.id, declaredBy: actor.id, declaredAt: at,
      }, serviceIds, at);
      const after = {
        title: created.title, description: created.description, severity: created.severity, status: created.status,
        commanderId: created.commanderId, services: services.map((s) => ({ id: s.id, name: s.name })),
      };
      await record(tx, created, actor.id, at, "declared", "incident.declared", null, after, null);
      return created;
    });
    return toView(d, inc);
  });
}

// ---------- changes ----------

interface Mutation {
  patch: IncidentPatch;
  serviceIds?: number[];
  type: ChangeType;
  event: EventType;
  before: unknown;
  after: unknown;
  reason: string | null;
}

/**
 * Shared write path: load -> authz -> version -> rules -> update + change row + outbox row in ONE transaction.
 * Any failure rolls all three back (REQ-13, TC-31).
 */
async function mutate(
  d: Deps, actor: CurrentUser, publicId: string, version: number, action: string,
  opts: { adminOnly?: boolean; allowArchived?: boolean },
  decide: (inc: Incident, tx: Store) => Promise<Mutation>,
) {
  return audited(d, action, actor, publicId, async () => {
    const inc = await d.store.transaction(async (tx) => {
      const cur = await tx.getIncidentByPublicId(publicId);
      if (!cur) throw notFound("Incident not found");
      if (opts.adminOnly ? !isAdmin(actor) : !canChange(actor, cur)) {
        throw forbidden(opts.adminOnly ? "Only an Admin can do this." : NO_PERMISSION);
      }
      if (cur.version !== version) throw new StaleVersionError(publicId);
      if (cur.archivedAt && !opts.allowArchived) throw invalid("archived", "This incident is archived. Unarchive it first.");
      const m = await decide(cur, tx);
      const at = d.clock();
      const updated = await tx.updateIncident(cur.id, m.patch, version, at);
      if (!updated) throw new StaleVersionError(publicId); // lost a race after the check above
      if (m.serviceIds) await tx.setIncidentServices(cur.id, m.serviceIds);
      await record(tx, updated, actor.id, at, m.type, m.event, m.before, m.after, m.reason);
      return updated;
    });
    return toView(d, inc);
  });
}

export function changeSeverity(d: Deps, actor: CurrentUser, publicId: string, i: { version: number; severity: SeverityKey; reason?: string }) {
  return mutate(d, actor, publicId, i.version, "severity", {}, async (inc) => {
    if (inc.severity === i.severity) throw invalid("no_change", "The incident already has this severity.");
    return {
      patch: { severity: i.severity }, type: "severity", event: "incident.severity_changed",
      before: { severity: inc.severity }, after: { severity: i.severity }, reason: i.reason?.trim() || null,
    };
  });
}

export function changeStatus(
  d: Deps, actor: CurrentUser, publicId: string,
  i: { version: number; status: Status; reason?: string; resolutionSummary?: string },
) {
  return mutate(d, actor, publicId, i.version, "status", {}, async (inc) => {
    if (inc.status === i.status) throw invalid("no_change", "The incident already has this status.");
    const summary = i.resolutionSummary?.trim();
    const reason = i.reason?.trim() || null;
    if (i.status === "resolved") {
      if (!summary) throw invalid("summary_required", "A resolution summary is required to resolve.", { resolutionSummary: "Required." });
      return {
        patch: { status: "resolved", resolutionSummary: summary, resolvedAt: d.clock() }, type: "resolve", event: "incident.resolved",
        before: { status: inc.status }, after: { status: "resolved", resolutionSummary: summary }, reason,
      };
    }
    if (i.resolutionSummary !== undefined && summary) {
      throw invalid("summary_not_allowed", "A resolution summary only applies when resolving.", { resolutionSummary: "Only with status Resolved." });
    }
    if (inc.status === "resolved") {
      // Reopen: the old summary moves into history (change.before) and is cleared from the record.
      return {
        patch: { status: i.status, resolutionSummary: null, resolvedAt: null }, type: "reopen", event: "incident.reopened",
        before: { status: "resolved", resolutionSummary: inc.resolutionSummary, resolvedAt: inc.resolvedAt?.toISOString() ?? null },
        after: { status: i.status }, reason,
      };
    }
    return {
      patch: { status: i.status }, type: "status", event: "incident.status_changed",
      before: { status: inc.status }, after: { status: i.status }, reason,
    };
  });
}

export function edit(
  d: Deps, actor: CurrentUser, publicId: string,
  i: { version: number; title?: string; description?: string; serviceIds?: number[] },
) {
  return mutate(d, actor, publicId, i.version, "edit", {}, async (inc, tx) => {
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const patch: IncidentPatch = {};
    if (i.title !== undefined && i.title !== inc.title) { patch.title = i.title; before.title = inc.title; after.title = i.title; }
    if (i.description !== undefined && i.description !== inc.description) {
      patch.description = i.description; before.description = inc.description; after.description = i.description;
    }
    let serviceIds: number[] | undefined;
    if (i.serviceIds !== undefined) {
      const ids = [...new Set(i.serviceIds)];
      if (!ids.length) throw invalid("services_required", "An incident needs at least one affected service.", { serviceIds: "Pick at least one service." });
      const current = await tx.getIncidentServices(inc.id);
      const currentIds = current.map((s) => s.id);
      const same = ids.length === currentIds.length && ids.every((x) => currentIds.includes(x));
      if (!same) {
        // Already-attached inactive services may stay; only NEW picks must be active (REQ-5).
        const next = await activeServices(tx, ids, currentIds);
        serviceIds = ids;
        before.services = current.map((s) => ({ id: s.id, name: s.name }));
        after.services = next.map((s) => ({ id: s.id, name: s.name }));
      }
    }
    if (!Object.keys(after).length) throw invalid("no_change", "Nothing to change.");
    return { patch, serviceIds, type: "edit", event: "incident.edited", before, after, reason: null };
  });
}

export function archive(d: Deps, actor: CurrentUser, publicId: string, version: number) {
  return mutate(d, actor, publicId, version, "archive", { adminOnly: true }, async (inc) => {
    if (inc.status !== "resolved") throw invalid("not_resolved", "Only Resolved incidents can be archived.");
    return {
      patch: { archivedAt: d.clock() }, type: "archive", event: "incident.archived",
      before: { archived: false }, after: { archived: true }, reason: null,
    };
  });
}

export function unarchive(d: Deps, actor: CurrentUser, publicId: string, version: number) {
  return mutate(d, actor, publicId, version, "unarchive", { adminOnly: true, allowArchived: true }, async (inc) => {
    if (!inc.archivedAt) throw invalid("not_archived", "The incident is not archived.");
    return {
      patch: { archivedAt: null }, type: "unarchive", event: "incident.unarchived",
      before: { archived: true }, after: { archived: false }, reason: null,
    };
  });
}

// ---------- catalog (Admin) ----------

export const listSeverities = (d: Deps) => d.store.listSeverities().then((all) => all.map((s) => ({ key: s.key, description: s.description, updatedAt: s.updatedAt.toISOString() })));

export async function updateSeverity(d: Deps, actor: CurrentUser, key: SeverityKey, description: string) {
  return d.store.transaction(async (tx) => {
    const before = (await tx.listSeverities()).find((s) => s.key === key);
    if (!before) throw notFound("Unknown severity");
    const at = d.clock();
    const after = await tx.updateSeverity(key, description, actor.id, at);
    await tx.insertCatalogAudit({
      id: randomUUID(), at, actorId: actor.id, subject: "severity", subjectId: key, action: "update",
      before: { description: before.description }, after: { description },
    });
    return { key, description: after!.description, updatedAt: at.toISOString() };
  });
}

const toService = (s: { id: number; name: string; active: boolean }) => ({ id: s.id, name: s.name, active: s.active });
export const listServices = (d: Deps, active?: boolean) => d.store.listServices(active).then((all) => all.map(toService));

export async function createService(d: Deps, actor: CurrentUser, name: string) {
  return d.store.transaction(async (tx) => {
    const at = d.clock();
    let s;
    try { s = await tx.insertService(name, at); } catch (e) { throw dupe(e); }
    await tx.insertCatalogAudit({ id: randomUUID(), at, actorId: actor.id, subject: "service", subjectId: String(s.id), action: "create", before: null, after: { name, active: true } });
    return toService(s);
  });
}

export async function updateService(d: Deps, actor: CurrentUser, id: number, patch: { name?: string; active?: boolean }) {
  return d.store.transaction(async (tx) => {
    const [before] = await tx.getServices([id]);
    if (!before) throw notFound("Service not found");
    let s;
    try { s = await tx.updateService(id, patch); } catch (e) { throw dupe(e); }
    const action = patch.active === undefined ? "rename" : patch.active ? "reactivate" : "deactivate";
    await tx.insertCatalogAudit({
      id: randomUUID(), at: d.clock(), actorId: actor.id, subject: "service", subjectId: String(id), action,
      before: { name: before.name, active: before.active }, after: { name: s!.name, active: s!.active },
    });
    return toService(s!);
  });
}

function dupe(e: unknown) {
  if (e instanceof DuplicateServiceError) return new AppError(409, "duplicate_name", "A service with this name already exists.", { name: "Already exists." });
  return e;
}
