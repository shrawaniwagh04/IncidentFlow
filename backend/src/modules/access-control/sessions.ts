import { createHash, randomBytes } from "node:crypto";
import type { Runtime } from "./runtime.js";
import type { Store } from "./store.js";
import type { User } from "./types.js";

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Creates a session; returns the clear token (only ever sent in the cookie, stored hashed). */
export async function createSession(rt: Runtime, store: Store, userId: string) {
  const token = randomBytes(32).toString("base64url");
  const now = rt.clock();
  await store.insertSession({
    idHash: hashToken(token), userId, createdAt: now, lastSeenAt: now,
    expiresAt: new Date(now.getTime() + rt.config.sessionAbsoluteMs), revokedAt: null,
  });
  return { token, maxAgeMs: rt.config.sessionAbsoluteMs };
}

const TOUCH_EVERY_MS = 60_000;

/**
 * Valid when not revoked, within idle and absolute expiry, and the user is active.
 * The user (and so the role) is read from the store on every call (REQ-6, REQ-7).
 */
export async function validateSession(rt: Runtime, token: string): Promise<{ user: User; idHash: string } | null> {
  const idHash = hashToken(token);
  const s = await rt.store.getSession(idHash);
  if (!s || s.revokedAt) return null;
  const now = rt.clock().getTime();
  if (now >= s.expiresAt.getTime()) return null;
  if (now - s.lastSeenAt.getTime() >= rt.config.sessionIdleMs) return null;
  const user = await rt.store.getUserById(s.userId);
  if (!user || user.status !== "active") return null;
  if (now - s.lastSeenAt.getTime() >= TOUCH_EVERY_MS) await rt.store.touchSession(idHash, new Date(now));
  return { user, idHash };
}
