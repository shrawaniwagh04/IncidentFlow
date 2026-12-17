import { writeAudit } from "./audit.js";
import type { IdpIdentity } from "./idp.js";
import type { Runtime } from "./runtime.js";
import { createSession } from "./sessions.js";
import type { User } from "./types.js";

export type LoginResult =
  | { ok: true; user: User; token: string; maxAgeMs: number }
  | { ok: false };

/**
 * Invite-only matching (REQ-3, A-2, ADR-5): by IdP subject first, then by verified email for a user
 * who has not signed in before. Every denial returns the same result; the real reason goes only to the audit log.
 */
export async function completeLogin(rt: Runtime, identity: IdpIdentity): Promise<LoginResult> {
  const email = identity.email.trim().toLowerCase();
  const now = rt.clock();

  return rt.store.transaction(async (tx) => {
    const deny = async (reason: string): Promise<LoginResult> => {
      await writeAudit(tx, now, { type: "login_denied", subjectEmail: email || null, detail: reason });
      return { ok: false };
    };

    if (!identity.emailVerified || !email) return deny("email_not_verified");

    let user = await tx.findUserBySubject(identity.subject);
    if (!user) {
      const byEmail = await tx.findUserByEmail(email);
      if (!byEmail) return deny("not_invited");
      if (byEmail.idpSubject && byEmail.idpSubject !== identity.subject) return deny("subject_mismatch");
      user = byEmail;
    }
    if (user.status === "deactivated") return deny("deactivated");

    // Only an invited user changes status (and so version); routine sign-ins must not make an
    // Admin's open edit stale (409) just because the user logged in.
    const updated = await tx.updateUser(
      user.id,
      { idpSubject: identity.subject, lastLoginAt: now, ...(user.status === "invited" ? { status: "active" as const } : {}) },
      now,
    );
    if (!updated) return deny("user_missing");
    const session = await createSession(rt, tx, updated.id);
    await writeAudit(tx, now, {
      type: "login_success", actorId: updated.id, subjectEmail: updated.email,
      before: { status: user.status }, after: { status: updated.status },
    });
    return { ok: true, user: updated, token: session.token, maxAgeMs: session.maxAgeMs };
  });
}
