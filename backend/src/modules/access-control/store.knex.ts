import type { Knex } from "knex";
import { DuplicateEmailError, type ListUsersQuery, type Store, type UserPatch } from "./store.js";
import type {
  AuditEntry, AuditType, OutboxRow, ServicePrincipal, SessionRow, User, UserSummary,
} from "./types.js";

type Row = Record<string, any>;

const toUser = (r: Row): User => ({
  id: r.id, email: r.email, displayName: r.display_name, role: r.role, status: r.status,
  idpSubject: r.idp_subject, invitedBy: r.invited_by, createdAt: r.created_at, lastLoginAt: r.last_login_at,
  version: r.version, updatedAt: r.updated_at, inviteEmailStatus: r.invite_email_status,
});
const toSession = (r: Row): SessionRow => ({
  idHash: r.id_hash, userId: r.user_id, createdAt: r.created_at, lastSeenAt: r.last_seen_at,
  expiresAt: r.expires_at, revokedAt: r.revoked_at,
});
const toAudit = (r: Row): AuditEntry => ({
  id: r.id, at: r.at, actorId: r.actor_id, subjectEmail: r.subject_email, type: r.type,
  before: r.before, after: r.after, detail: r.detail, via: r.via,
});
const patchColumns: Record<keyof UserPatch, string> = {
  role: "role", status: "status", displayName: "display_name", idpSubject: "idp_subject",
  lastLoginAt: "last_login_at", inviteEmailStatus: "invite_email_status",
};
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export class KnexStore implements Store {
  constructor(private db: Knex | Knex.Transaction) {}

  transaction<T>(fn: (tx: Store) => Promise<T>): Promise<T> {
    // Nested call inside an existing transaction reuses it.
    if ("commit" in this.db) return fn(this);
    return (this.db as Knex).transaction((trx) => fn(new KnexStore(trx)));
  }

  async getUserById(id: string) {
    const r = await this.db("user").where({ id }).first();
    return r ? toUser(r) : null;
  }
  async getUsersByIds(ids: string[]) {
    if (!ids.length) return [];
    return (await this.db("user").whereIn("id", ids)).map(toUser);
  }
  async findUserByEmail(emailLower: string) {
    const r = await this.db("user").whereRaw("lower(email) = ?", [emailLower]).first();
    return r ? toUser(r) : null;
  }
  async findUserBySubject(subject: string) {
    const r = await this.db("user").where({ idp_subject: subject }).first();
    return r ? toUser(r) : null;
  }
  async insertUser(u: Omit<User, "version" | "updatedAt">) {
    try {
      const [r] = await this.db("user")
        .insert({
          id: u.id, email: u.email, display_name: u.displayName, role: u.role, status: u.status,
          idp_subject: u.idpSubject, invited_by: u.invitedBy, created_at: u.createdAt, last_login_at: u.lastLoginAt,
          updated_at: u.createdAt, invite_email_status: u.inviteEmailStatus,
        })
        .returning("*");
      return toUser(r);
    } catch (e: any) {
      if (e?.code === "23505" && String(e.constraint).includes("user_email")) throw new DuplicateEmailError();
      throw e;
    }
  }
  async updateUser(id: string, patch: UserPatch, at: Date, expectedVersion?: number) {
    // Only role/status/name changes bump the optimistic-lock version; sign-in bookkeeping does not.
    const bump = "role" in patch || "status" in patch || "displayName" in patch;
    const set: Row = { updated_at: at, ...(bump ? { version: this.db.raw("version + 1") } : {}) };
    for (const [k, v] of Object.entries(patch)) set[patchColumns[k as keyof UserPatch]] = v;
    const q = this.db("user").where({ id });
    if (expectedVersion !== undefined) q.andWhere({ version: expectedVersion });
    const [r] = await q.update(set).returning("*");
    return r ? toUser(r) : null;
  }
  async lockActiveAdmins() {
    const rows = await this.db("user").where({ role: "admin", status: "active" }).orderBy("id").forUpdate().select("id");
    return rows.map((r: Row) => r.id as string);
  }
  async listUsers(q: ListUsersQuery) {
    const base = this.db("user");
    if (q.role) base.where({ role: q.role });
    if (q.status) base.where({ status: q.status });
    if (q.q) {
      const like = `%${escapeLike(q.q.toLowerCase())}%`;
      base.where((b) => b.whereRaw("lower(email) LIKE ?", [like]).orWhereRaw("lower(display_name) LIKE ?", [like]));
    }
    const [{ count }] = await base.clone().count({ count: "*" });
    const rows = await base.orderBy([{ column: "display_name" }, { column: "id" }]).limit(q.pageSize).offset((q.page - 1) * q.pageSize);
    return { items: rows.map(toUser), total: Number(count) };
  }
  async lookupUsers(q: string, activeOnly: boolean, limit: number): Promise<UserSummary[]> {
    const like = `%${escapeLike(q.toLowerCase())}%`;
    const qb = this.db("user")
      .where((b) => b.whereRaw("lower(email) LIKE ?", [like]).orWhereRaw("lower(display_name) LIKE ?", [like]))
      .orderBy("display_name").limit(limit).select("id", "display_name", "email");
    if (activeOnly) qb.andWhere({ status: "active" });
    return (await qb).map((r: Row) => ({ id: r.id, displayName: r.display_name, email: r.email }));
  }

  async insertSession(s: SessionRow) {
    await this.db("session").insert({
      id_hash: s.idHash, user_id: s.userId, created_at: s.createdAt, last_seen_at: s.lastSeenAt,
      expires_at: s.expiresAt, revoked_at: s.revokedAt,
    });
  }
  async getSession(h: string) {
    const r = await this.db("session").where({ id_hash: h }).first();
    return r ? toSession(r) : null;
  }
  async touchSession(h: string, at: Date) { await this.db("session").where({ id_hash: h }).update({ last_seen_at: at }); }
  async revokeSession(h: string, at: Date) {
    await this.db("session").where({ id_hash: h }).whereNull("revoked_at").update({ revoked_at: at });
  }
  async revokeAllSessions(userId: string, at: Date) {
    return this.db("session").where({ user_id: userId }).whereNull("revoked_at").update({ revoked_at: at });
  }

  async insertAudit(e: AuditEntry) {
    await this.db("auth_audit").insert({
      id: e.id, at: e.at, actor_id: e.actorId, subject_email: e.subjectEmail, type: e.type,
      before: JSON.stringify(e.before ?? null), after: JSON.stringify(e.after ?? null), detail: e.detail, via: e.via,
    });
  }
  async listAudit(q: { userEmail?: string; actorId?: string; type?: AuditType; page: number; pageSize: number }) {
    const base = this.db("auth_audit");
    if (q.userEmail) base.where({ subject_email: q.userEmail });
    if (q.actorId) base.where({ actor_id: q.actorId });
    if (q.type) base.where({ type: q.type });
    const [{ count }] = await base.clone().count({ count: "*" });
    const rows = await base.orderBy("at", "desc").limit(q.pageSize).offset((q.page - 1) * q.pageSize);
    return { items: rows.map(toAudit), total: Number(count) };
  }

  async insertOutbox(e: { id: string; eventType: string; payload: unknown; createdAt: Date }) {
    await this.db("access_control_outbox").insert({
      id: e.id, event_type: e.eventType, payload: JSON.stringify(e.payload), created_at: e.createdAt,
    });
  }
  async claimOutbox(limit: number): Promise<OutboxRow[]> {
    const rows = await this.db("access_control_outbox").whereNull("delivered_at")
      .orderBy("created_at").limit(limit).forUpdate().skipLocked();
    return rows.map((r: Row) => ({
      id: r.id, eventType: r.event_type, payload: r.payload, createdAt: r.created_at,
      deliveredAt: r.delivered_at, attempts: r.attempts,
    }));
  }
  async markOutbox(id: string, delivered: boolean, at: Date) {
    await this.db("access_control_outbox").where({ id }).update({
      attempts: this.db.raw("attempts + 1"), ...(delivered ? { delivered_at: at } : {}),
    });
  }

  async getPrincipalByName(name: string): Promise<ServicePrincipal | null> {
    const r = await this.db("service_principal").where({ name }).first();
    return r ? { id: r.id, name: r.name, secretRef: r.secret_ref, active: r.active } : null;
  }
  async insertPrincipal(p: ServicePrincipal) {
    await this.db("service_principal").insert({ id: p.id, name: p.name, secret_ref: p.secretRef, active: p.active });
  }
}
