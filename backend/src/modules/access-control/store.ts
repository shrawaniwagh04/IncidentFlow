import type {
  AuditEntry, AuditType, OutboxRow, ServicePrincipal, SessionRow, User, UserEventType, UserSummary, Role, UserStatus,
} from "./types.js";

export class DuplicateEmailError extends Error {}

export interface ListUsersQuery {
  q?: string;
  role?: Role;
  status?: UserStatus;
  page: number;
  pageSize: number;
}

export type UserPatch = Partial<
  Pick<User, "role" | "status" | "displayName" | "idpSubject" | "lastLoginAt" | "inviteEmailStatus">
>;

/**
 * Persistence port. Two implementations: Knex/PostgreSQL (production) and in-memory (unit tests).
 * Services hold all rules; the store holds no business logic.
 */
export interface Store {
  transaction<T>(fn: (tx: Store) => Promise<T>): Promise<T>;

  getUserById(id: string): Promise<User | null>;
  getUsersByIds(ids: string[]): Promise<User[]>;
  findUserByEmail(emailLower: string): Promise<User | null>;
  findUserBySubject(subject: string): Promise<User | null>;
  /** Throws DuplicateEmailError when the (case-insensitive) email exists. */
  insertUser(u: Omit<User, "version" | "updatedAt">): Promise<User>;
  /** Optimistic update. With expectedVersion, returns null when stale. Bumps version. */
  updateUser(id: string, patch: UserPatch, at: Date, expectedVersion?: number): Promise<User | null>;
  /** Locks and returns ids of active admins (row locks held until the transaction ends). */
  lockActiveAdmins(): Promise<string[]>;
  listUsers(q: ListUsersQuery): Promise<{ items: User[]; total: number }>;
  lookupUsers(q: string, activeOnly: boolean, limit: number): Promise<UserSummary[]>;

  insertSession(s: SessionRow): Promise<void>;
  getSession(idHash: string): Promise<SessionRow | null>;
  touchSession(idHash: string, at: Date): Promise<void>;
  revokeSession(idHash: string, at: Date): Promise<void>;
  revokeAllSessions(userId: string, at: Date): Promise<number>;

  insertAudit(e: AuditEntry): Promise<void>;
  listAudit(q: { userEmail?: string; actorId?: string; type?: AuditType; page: number; pageSize: number }): Promise<{ items: AuditEntry[]; total: number }>;

  insertOutbox(e: { id: string; eventType: UserEventType; payload: unknown; createdAt: Date }): Promise<void>;
  /** Locks up to `limit` undelivered rows (SKIP LOCKED) inside the surrounding transaction. */
  claimOutbox(limit: number): Promise<OutboxRow[]>;
  markOutbox(id: string, delivered: boolean, at: Date): Promise<void>;

  getPrincipalByName(name: string): Promise<ServicePrincipal | null>;
  insertPrincipal(p: ServicePrincipal): Promise<void>;
}
