export const ROLES = ["admin", "responder", "stakeholder"] as const;
export type Role = (typeof ROLES)[number];
export type UserStatus = "invited" | "active" | "deactivated";
export type InviteEmailStatus = "sent" | "failed" | null;

export interface User {
  id: string;
  email: string; // stored lower-cased
  displayName: string;
  role: Role;
  status: UserStatus;
  idpSubject: string | null;
  invitedBy: string | null;
  createdAt: Date;
  lastLoginAt: Date | null;
  version: number;
  updatedAt: Date;
  inviteEmailStatus: InviteEmailStatus;
}

/** What other modules get from getCurrentUser()/getUser(). */
export interface CurrentUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  status: UserStatus;
}

/** Minimal fields for pickers (REQ-10, TC-24). */
export interface UserSummary {
  id: string;
  displayName: string;
  email: string;
}

export interface SessionRow {
  idHash: string;
  userId: string;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date; // absolute expiry
  revokedAt: Date | null;
}

export const AUDIT_TYPES = [
  "login_success", "login_denied", "login_error", "logout", "invited", "role_changed",
  "deactivated", "reactivated", "session_revoked", "principal_denied",
] as const;
export type AuditType = (typeof AUDIT_TYPES)[number];
export interface AuditEntry {
  id: string;
  at: Date;
  actorId: string | null;
  subjectEmail: string | null;
  type: AuditType;
  before: unknown;
  after: unknown;
  detail: string | null;
  via: string | null;
}

export type UserEventType = "user.invited" | "user.role_changed" | "user.deactivated" | "user.reactivated";

export interface OutboxRow {
  id: string;
  eventType: UserEventType;
  payload: unknown;
  createdAt: Date;
  deliveredAt: Date | null;
  attempts: number;
}

export interface ServicePrincipal {
  id: string;
  name: string;
  secretRef: string; // name of the secret in the secret store / env; never the secret itself
  active: boolean;
}

/** Route rule: deny by default (REQ-9, ADR-6). */
export type Rule =
  | { public: true }
  | { roles: readonly Role[]; noPrincipal?: boolean };

export const ANY_ROLE: readonly Role[] = ROLES;

export interface RequestContext {
  user: CurrentUser;
  /** Name of the service principal when acting on behalf of a user (REQ-18). */
  via: string | null;
  kind: "session" | "principal" | "dev";
  sessionHash: string | null;
}
