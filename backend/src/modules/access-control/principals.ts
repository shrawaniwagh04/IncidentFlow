import { createHash, timingSafeEqual } from "node:crypto";
import { unauthenticated } from "./errors.js";
import { writeAudit } from "./audit.js";
import { toCurrentUser } from "./identity.js";
import type { Runtime } from "./runtime.js";
import type { RequestContext } from "./types.js";

const digest = (s: string) => createHash("sha256").update(s).digest();
export const safeEqual = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

/**
 * actAs (REQ-18): a registered, active principal with a valid secret may act as a named ACTIVE user.
 * The result is a context identical to that user's own session (same role checks), plus `via`.
 * Every refusal is a plain 401 and is audited without the secret.
 */
export async function actAs(rt: Runtime, principalName: string, secret: string, userId: string): Promise<RequestContext> {
  const deny = async (reason: string): Promise<never> => {
    await writeAudit(rt.store, rt.clock(), { type: "principal_denied", detail: reason, via: principalName.slice(0, 100) });
    throw unauthenticated();
  };
  const p = await rt.store.getPrincipalByName(principalName);
  if (!p || !p.active) return deny("unknown_or_inactive_principal");
  const expected = rt.secrets(p.secretRef);
  if (!expected || !safeEqual(secret, expected)) return deny("bad_secret");
  const user = await rt.store.getUserById(userId);
  if (!user) return deny("unknown_user");
  if (user.status !== "active") return deny("user_not_active");
  return { user: toCurrentUser(user), via: p.name, kind: "principal", sessionHash: null };
}
