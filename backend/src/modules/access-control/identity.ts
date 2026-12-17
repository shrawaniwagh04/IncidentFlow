import type { Runtime } from "./runtime.js";
import type { CurrentUser, User, UserSummary } from "./types.js";

let current: Runtime | null = null;
export function setRuntime(rt: Runtime) { current = rt; }
export function runtime(): Runtime {
  if (!current) throw new Error("access-control is not registered");
  return current;
}

export const toCurrentUser = (u: User): CurrentUser => ({
  id: u.id, email: u.email, displayName: u.displayName, role: u.role, status: u.status,
});

/** Includes deactivated users so history keeps showing names (REQ-10, TC-18). */
export async function getUser(id: string): Promise<CurrentUser | null> {
  const u = await runtime().store.getUserById(id);
  return u ? toCurrentUser(u) : null;
}

/** Batch variant for lists (review R-C4); unknown ids are simply absent. */
export async function getUsers(ids: string[]): Promise<CurrentUser[]> {
  return (await runtime().store.getUsersByIds([...new Set(ids)])).map(toCurrentUser);
}

/** Minimal fields only; used by owner/responder pickers (REQ-10, TC-24). */
export async function lookupUsers(query: string, opts: { activeOnly?: boolean } = {}): Promise<UserSummary[]> {
  return runtime().store.lookupUsers(query, opts.activeOnly ?? true, 20);
}
