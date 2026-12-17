import { randomUUID } from "node:crypto";
import type { CurrentUser } from "../access-control/index.js";
import type { Logger } from "../access-control/scrub.js";
import { AppError } from "../access-control/errors.js";
import type { IncidentEvent, EventType } from "../incident-lifecycle/types.js";
import type { RolesMetrics } from "./metrics.js";
import { DuplicateResponderError, type RolesStore } from "./store.js";
import type { IncidentRef, RoleChange, RoleChangeType, RoleEventType } from "./types.js";

export interface UserDirectory {
  get(id: string): Promise<CurrentUser | null>;
  getMany(ids: string[]): Promise<CurrentUser[]>;
}

export interface Deps {
  store: RolesStore;
  clock: () => Date;
  log: Logger;
  users: UserDirectory;
  metrics: RolesMetrics;
}

/** Thrown when `expectedCommanderId` no longer matches. The route answers 409 with the current people summary (REQ-13). */
export class CommanderConflictError extends Error {
  constructor(public publicId: string) { super("commander changed"); }
}

const notFound = () => new AppError(404, "not_found", "Incident not found");
const rule = (code: string, message: string, fields?: Record<string, string>) => new AppError(422, code, message, fields);
const NO_PERMISSION = "Only the IC or an Admin can change this.";

export const isEligible = (u: CurrentUser | null | undefined): u is CurrentUser =>
  !!u && u.status === "active" && (u.role === "responder" || u.role === "admin");

const mayWrite = (actor: CurrentUser, inc: IncidentRef) => actor.role === "admin" || (actor.role === "responder" && inc.commanderId === actor.id);

// ---------- helpers ----------

/** Times a write and logs one structured line per write (ids only, no secrets). */
async function audited<T>(d: Deps, action: string, actor: CurrentUser, publicId: string, fn: () => Promise<T>): Promise<T> {
  const t0 = performance.now();
  try {
    const out = await fn();
    const ms = performance.now() - t0;
    d.metrics.recordWrite(ms);
    d.log("role_write", { publicId, actor: actor.id, action, outcome: "ok", latencyMs: Math.round(ms) });
    return out;
  } catch (e) {
    const conflict = e instanceof CommanderConflictError;
    if (conflict) d.metrics.conflicts++; else d.metrics.failures++;
    d.log("role_write", {
      publicId, actor: actor.id, action, outcome: conflict ? "conflict" : "rejected",
      code: (e as { code?: string }).code, latencyMs: Math.round(performance.now() - t0),
    });
    throw e;
  }
}

/** Writes the role_change row and the outbox row (same transaction as the caller's write). */
async function record(
  tx: RolesStore, inc: IncidentRef, actorId: string, at: Date, type: RoleChangeType, event: RoleEventType,
  subjectUserId: string, before: unknown, after: unknown, note: string | null, eventPayload: object,
) {
  const change: RoleChange = { id: randomUUID(), incidentId: inc.id, actorId, at, type, subjectUserId, before, after, note };
  await tx.insertRoleChange(change);
  const eventId = randomUUID();
  // Same envelope as lifecycle events; `type` is a role event type (see interface.md), so the lifecycle union is widened here.
  const envelope = { eventId, type: event, incidentId: inc.id, actorId, at: at.toISOString(), payload: { publicId: inc.publicId, ...eventPayload } };
  await tx.insertOutbox({
    eventId, eventType: event as EventType, incidentId: inc.id,
    payload: envelope as unknown as IncidentEvent, createdAt: at, nextAttemptAt: at,
  });
}

/** Locks the incident and applies the shared write rules: authorization, then archived (REQ-10, 14). */
async function lockedForWrite(tx: RolesStore, actor: CurrentUser, publicId: string, firstChecks?: (inc: IncidentRef) => void) {
  const found = await tx.getIncident(publicId);
  if (!found) throw notFound();
  const inc = await tx.lockIncident(found.id);
  if (!inc) throw notFound();
  firstChecks?.(inc);
  if (!mayWrite(actor, inc)) throw new AppError(403, "forbidden", NO_PERMISSION);
  if (inc.archivedAt) throw rule("incident_archived", "This incident is archived. Unarchive it to change who is working on it.");
  return inc;
}

// ---------- read ----------

const person = (id: string, users: CurrentUser[]) => {
  const u = users.find((x) => x.id === id);
  return { user: { id, displayName: u?.displayName ?? "Unknown user" }, active: u?.status === "active" };
};

export async function getPeople(d: Deps, publicId: string) {
  const inc = await d.store.getIncident(publicId);
  if (!inc) throw notFound();
  const responders = await d.store.listActiveResponders(inc.id);
  const users = await d.users.getMany([inc.commanderId, ...responders.map((r) => r.userId)]);
  return {
    archived: inc.archivedAt !== null,
    commander: person(inc.commanderId, users),
    // The IC is never duplicated in the responder list (REQ-7).
    responders: responders.filter((r) => r.userId !== inc.commanderId).map((r) => ({
      ...person(r.userId, users), label: r.label, addedAt: r.addedAt.toISOString(),
    })),
  };
}
export type People = Awaited<ReturnType<typeof getPeople>>;

export async function listRoleChanges(d: Deps, publicId: string) {
  const inc = await d.store.getIncident(publicId);
  if (!inc) throw notFound();
  const changes = await d.store.listRoleChanges(inc.id);
  const users = await d.users.getMany([...new Set(changes.flatMap((c) => [c.actorId, c.subjectUserId]))]);
  const name = (id: string) => ({ id, displayName: users.find((u) => u.id === id)?.displayName ?? "Unknown user" });
  return changes.map((c) => ({
    id: c.id, type: c.type, at: c.at.toISOString(), note: c.note, before: c.before, after: c.after,
    actor: name(c.actorId), subject: name(c.subjectUserId),
  }));
}

// ---------- responders ----------

async function requireEligible(d: Deps, userId: string, field: string, code: string) {
  const u = await d.users.get(userId);
  if (!isEligible(u)) {
    throw rule(code, "Pick an active user whose role is Responder or Admin.", { [field]: "Not an active Responder or Admin." });
  }
  return u;
}

export async function addResponder(d: Deps, actor: CurrentUser, publicId: string, input: { userId: string; label: string | null }) {
  return audited(d, "add_responder", actor, publicId, async () => {
    await requireEligibleOrReject(d, actor, publicId, input.userId);
    const at = d.clock();
    await d.store.transaction(async (tx) => {
      const inc = await lockedForWrite(tx, actor, publicId);
      if (input.userId === inc.commanderId) {
        throw rule("already_commander", "This user is the Incident Commander.", { userId: "Already the IC." });
      }
      try {
        await tx.insertResponder({ id: randomUUID(), incidentId: inc.id, userId: input.userId, label: input.label, addedBy: actor.id, addedAt: at, removedBy: null, removedAt: null });
      } catch (e) {
        if (e instanceof DuplicateResponderError) throw new AppError(409, "already_responder", "This user is already a responder.");
        throw e;
      }
      await record(tx, inc, actor.id, at, "responder_added", "incident.responder_added", input.userId, null, { label: input.label }, null,
        { userId: input.userId, label: input.label });
    });
    return getPeople(d, publicId);
  });
}

/** Cheap pre-checks before taking the lock: unknown incident (404) and authorization (403) come before target validation (422). */
async function requireEligibleOrReject(d: Deps, actor: CurrentUser, publicId: string, userId: string) {
  const inc = await d.store.getIncident(publicId);
  if (!inc) throw notFound();
  if (!mayWrite(actor, inc)) throw new AppError(403, "forbidden", NO_PERMISSION);
  await requireEligible(d, userId, "userId", "ineligible_user");
}

export async function removeResponder(d: Deps, actor: CurrentUser, publicId: string, userId: string) {
  return audited(d, "remove_responder", actor, publicId, async () => {
    const at = d.clock();
    await d.store.transaction(async (tx) => {
      const inc = await lockedForWrite(tx, actor, publicId);
      if (userId === inc.commanderId) throw rule("is_commander", "This user is the Incident Commander. Hand off command first.");
      const row = await tx.getActiveResponder(inc.id, userId);
      if (!row) throw new AppError(404, "not_found", "That user is not a responder on this incident.");
      await tx.closeResponder(inc.id, userId, actor.id, at);
      await record(tx, inc, actor.id, at, "responder_removed", "incident.responder_removed", userId, { label: row.label }, null, null,
        { userId, label: row.label });
    });
  });
}

export async function setLabel(d: Deps, actor: CurrentUser, publicId: string, userId: string, label: string | null) {
  return audited(d, "set_label", actor, publicId, async () => {
    const at = d.clock();
    await d.store.transaction(async (tx) => {
      const inc = await lockedForWrite(tx, actor, publicId);
      const row = await tx.getActiveResponder(inc.id, userId);
      if (!row) throw new AppError(404, "not_found", "That user is not a responder on this incident.");
      if (row.label !== label) {
        await tx.setLabel(inc.id, userId, label);
        await record(tx, inc, actor.id, at, "label_changed", "incident.responder_label_changed", userId, { label: row.label }, { label }, null,
          { userId, before: row.label, after: label });
      }
    });
    return getPeople(d, publicId);
  });
}

// ---------- handoff ----------

export interface HandoffInput { toUserId: string; expectedCommanderId: string; note: string | null }

/** The single writer of incident.commander_id after declaration (REQ-1, 9, 13). Everything below commits or rolls back as one. */
export async function changeCommander(d: Deps, actor: CurrentUser, publicId: string, input: HandoffInput) {
  return audited(d, "change_commander", actor, publicId, async () => {
    const pre = await d.store.getIncident(publicId);
    if (!pre) throw notFound();
    if (!mayWrite(actor, pre)) throw new AppError(403, "forbidden", NO_PERMISSION);
    const target = await d.users.get(input.toUserId);
    const at = d.clock();
    await d.store.transaction(async (tx) => {
      // Expected-IC check comes before authorization and target rules: a stale caller gets 409 with the new IC.
      const inc = await lockedForWrite(tx, actor, publicId, (locked) => {
        if (locked.commanderId !== input.expectedCommanderId) throw new CommanderConflictError(publicId);
      });
      if (inc.commanderId === input.toUserId) throw rule("same_commander", "That user is already the Incident Commander.", { toUserId: "Already the IC." });
      if (!isEligible(target)) {
        throw rule("invalid_commander", "Pick an active user whose role is Responder or Admin.", { toUserId: "Not an active Responder or Admin." });
      }
      const from = inc.commanderId;
      await tx.setCommander(inc.id, input.toUserId);
      await tx.closeResponder(inc.id, input.toUserId, actor.id, at); // the new IC leaves the responder list
      await tx.insertResponder({ id: randomUUID(), incidentId: inc.id, userId: from, label: null, addedBy: actor.id, addedAt: at, removedBy: null, removedAt: null }); // A-2
      await record(tx, inc, actor.id, at, "commander_changed", "incident.commander_changed", input.toUserId,
        { commanderId: from }, { commanderId: input.toUserId }, input.note, { from, to: input.toUserId, note: input.note });
    });
    d.metrics.handoffs++;
    return getPeople(d, publicId);
  });
}
