import { randomUUID } from "node:crypto";
import { writeAudit } from "./audit.js";
import { AppError, conflict, lastAdmin, notFound } from "./errors.js";
import { enqueueEvent } from "./outbox.js";
import type { Runtime } from "./runtime.js";
import { DuplicateEmailError, type Store } from "./store.js";
import type { CurrentUser, Role, User, UserStatus } from "./types.js";

const ROLE_LABEL: Record<Role, string> = { admin: "Admin", responder: "Responder", stakeholder: "Stakeholder" };

const snapshot = (u: User) => ({ role: u.role, status: u.status });

export async function inviteUser(
  rt: Runtime, actor: CurrentUser,
  input: { email: string; role: Role; displayName?: string },
): Promise<User> {
  const email = input.email.trim().toLowerCase();
  const now = rt.clock();
  let user: User;
  try {
    user = await rt.store.transaction(async (tx) => {
      const u = await tx.insertUser({
        id: randomUUID(), email, displayName: input.displayName?.trim() || email.split("@")[0]!,
        role: input.role, status: "invited", idpSubject: null, invitedBy: actor.id,
        createdAt: now, lastLoginAt: null, inviteEmailStatus: null,
      });
      await writeAudit(tx, now, { type: "invited", actorId: actor.id, subjectEmail: email, after: snapshot(u) });
      await enqueueEvent(tx, now, { type: "user.invited", userId: u.id, actorId: actor.id, before: null, after: snapshot(u) });
      return u;
    });
  } catch (e) {
    if (e instanceof DuplicateEmailError) {
      throw conflict("duplicate_email", "A user with this email already exists. If they are deactivated, reactivate them instead.");
    }
    throw e;
  }

  // Invite email after commit: a send failure never fails or rolls back the invite (design, R-T1).
  let status: "sent" | "failed" = "sent";
  try {
    await rt.email.send({
      to: email,
      subject: "You have been invited to Incident Flow",
      text: `You have been invited to Incident Flow as ${ROLE_LABEL[user.role]}. Sign in with ${rt.config.providerName}: ${rt.config.appBaseUrl}`,
    });
  } catch {
    status = "failed";
    rt.log("invite_email_failed", { userId: user.id });
  }
  return (await rt.store.updateUser(user.id, { inviteEmailStatus: status }, rt.clock())) ?? user;
}

/**
 * Role and/or status change with optimistic locking and the last-admin rule (REQ-6/7/8).
 * Deactivation revokes every session of the user in the same transaction.
 */
export async function updateUser(
  rt: Runtime, actor: CurrentUser, id: string,
  input: { version: number; role?: Role; status?: Extract<UserStatus, "active" | "deactivated"> },
): Promise<User> {
  const now = rt.clock();
  return rt.store.transaction(async (tx: Store) => {
    const target = await tx.getUserById(id);
    if (!target) throw notFound("User not found");
    if (target.version !== input.version) throw conflict("stale_version", "This user was changed by someone else. Reload and try again.");

    const patch: { role?: Role; status?: UserStatus } = {};
    if (input.role && input.role !== target.role) patch.role = input.role;
    if (input.status === "deactivated" && target.status !== "deactivated") patch.status = "deactivated";
    if (input.status === "active" && target.status === "deactivated") patch.status = target.idpSubject ? "active" : "invited";
    if (input.status === "active" && target.status === "invited") {
      throw new AppError(400, "invalid_transition", "An invited user becomes active on their first sign-in.", { status: "invalid" });
    }
    if (!patch.role && !patch.status) return target; // nothing to change

    const wasActiveAdmin = target.role === "admin" && target.status === "active";
    const staysActiveAdmin = (patch.role ?? target.role) === "admin" && (patch.status ?? target.status) === "active";
    if (wasActiveAdmin && !staysActiveAdmin) {
      // Row-lock all active admins so two concurrent demotions cannot both pass (TC-16).
      const admins = await tx.lockActiveAdmins();
      if (admins.filter((a) => a !== target.id).length === 0) throw lastAdmin();
    }

    const updated = await tx.updateUser(id, patch, now, input.version);
    if (!updated) throw conflict("stale_version", "This user was changed by someone else. Reload and try again.");

    if (patch.role) {
      const b = { role: target.role }, a = { role: updated.role };
      await writeAudit(tx, now, { type: "role_changed", actorId: actor.id, subjectEmail: target.email, before: b, after: a });
      await enqueueEvent(tx, now, { type: "user.role_changed", userId: id, actorId: actor.id, before: b, after: a });
    }
    if (patch.status) {
      const deactivating = patch.status === "deactivated";
      const b = { status: target.status }, a = { status: updated.status };
      await writeAudit(tx, now, { type: deactivating ? "deactivated" : "reactivated", actorId: actor.id, subjectEmail: target.email, before: b, after: a });
      await enqueueEvent(tx, now, { type: deactivating ? "user.deactivated" : "user.reactivated", userId: id, actorId: actor.id, before: b, after: a });
      if (deactivating) {
        const n = await tx.revokeAllSessions(id, now);
        if (n > 0) await writeAudit(tx, now, { type: "session_revoked", actorId: actor.id, subjectEmail: target.email, detail: `${n} session(s) revoked on deactivation` });
      }
    }
    return updated;
  });
}

/** First Admin bootstrap from config (REQ-3, REQ-8, TC-37). Idempotent. */
export async function seedInitialAdmin(rt: Runtime, email: string): Promise<void> {
  const lower = email.trim().toLowerCase();
  const now = rt.clock();
  await rt.store.transaction(async (tx) => {
    if (await tx.findUserByEmail(lower)) return;
    try {
      const u = await tx.insertUser({
        id: randomUUID(), email: lower, displayName: lower.split("@")[0]!, role: "admin", status: "invited",
        idpSubject: null, invitedBy: null, createdAt: now, lastLoginAt: null, inviteEmailStatus: null,
      });
      await writeAudit(tx, now, { type: "invited", subjectEmail: lower, after: snapshot(u), detail: "seeded from INITIAL_ADMIN_EMAIL" });
    } catch (e) {
      if (!(e instanceof DuplicateEmailError)) throw e; // another instance seeded it first
    }
  });
}
