import { DuplicateEmailError, type ListUsersQuery, type Store, type UserPatch } from "./store.js";
import type { AuditEntry, OutboxRow, ServicePrincipal, SessionRow, User } from "./types.js";

interface State {
  users: Map<string, User>;
  sessions: Map<string, SessionRow>;
  audit: AuditEntry[];
  outbox: OutboxRow[];
  principals: Map<string, ServicePrincipal>;
}

const clone = <T>(v: T): T => structuredClone(v);

/** In-memory Store for tests. Transactions are serialised and rolled back by snapshot. */
export class MemoryStore implements Store {
  private state: State;
  private inTx: boolean;

  constructor(shared?: { state: State; lock: { p: Promise<void> } }, inTx = false) {
    this.state = shared?.state ?? {
      users: new Map(), sessions: new Map(), audit: [], outbox: [], principals: new Map(),
    };
    this.inTx = inTx;
    this.shared = shared?.lock ?? { p: Promise.resolve() };
  }
  private shared: { p: Promise<void> };

  async transaction<T>(fn: (tx: Store) => Promise<T>): Promise<T> {
    if (this.inTx) return fn(this);
    const prev = this.shared.p;
    let release!: () => void;
    this.shared.p = new Promise<void>((r) => (release = r));
    await prev;
    const snapshot: State = {
      users: clone(this.state.users), sessions: clone(this.state.sessions), audit: clone(this.state.audit),
      outbox: clone(this.state.outbox), principals: clone(this.state.principals),
    };
    try {
      return await fn(new MemoryStore({ state: this.state, lock: this.shared }, true));
    } catch (e) {
      Object.assign(this.state, snapshot);
      throw e;
    } finally {
      release();
    }
  }

  // test helpers
  get auditRows() { return this.state.audit; }
  get outboxRows() { return this.state.outbox; }
  get sessionRows() { return this.state.sessions; }

  async getUserById(id: string) { const u = this.state.users.get(id); return u ? clone(u) : null; }
  async getUsersByIds(ids: string[]) { return ids.flatMap((i) => { const u = this.state.users.get(i); return u ? [clone(u)] : []; }); }
  async findUserByEmail(e: string) { return clone([...this.state.users.values()].find((u) => u.email === e) ?? null); }
  async findUserBySubject(s: string) { return clone([...this.state.users.values()].find((u) => u.idpSubject === s) ?? null); }
  async insertUser(u: Omit<User, "version" | "updatedAt">) {
    if ([...this.state.users.values()].some((x) => x.email.toLowerCase() === u.email.toLowerCase())) throw new DuplicateEmailError();
    const row: User = { ...u, version: 1, updatedAt: u.createdAt };
    this.state.users.set(row.id, row);
    return clone(row);
  }
  async updateUser(id: string, patch: UserPatch, at: Date, expectedVersion?: number) {
    const u = this.state.users.get(id);
    if (!u || (expectedVersion !== undefined && u.version !== expectedVersion)) return null;
    const bump = "role" in patch || "status" in patch || "displayName" in patch;
    Object.assign(u, patch, { version: u.version + (bump ? 1 : 0), updatedAt: at });
    return clone(u);
  }
  async lockActiveAdmins() {
    return [...this.state.users.values()].filter((u) => u.role === "admin" && u.status === "active").map((u) => u.id).sort();
  }
  async listUsers(q: ListUsersQuery) {
    const needle = q.q?.toLowerCase();
    const all = [...this.state.users.values()]
      .filter((u) => (!q.role || u.role === q.role) && (!q.status || u.status === q.status))
      .filter((u) => !needle || u.email.includes(needle) || u.displayName.toLowerCase().includes(needle))
      .sort((a, b) => a.displayName.localeCompare(b.displayName) || a.id.localeCompare(b.id));
    return { items: clone(all.slice((q.page - 1) * q.pageSize, q.page * q.pageSize)), total: all.length };
  }
  async lookupUsers(q: string, activeOnly: boolean, limit: number) {
    const needle = q.toLowerCase();
    return [...this.state.users.values()]
      .filter((u) => (!activeOnly || u.status === "active") && (u.email.includes(needle) || u.displayName.toLowerCase().includes(needle)))
      .sort((a, b) => a.displayName.localeCompare(b.displayName))
      .slice(0, limit)
      .map((u) => ({ id: u.id, displayName: u.displayName, email: u.email }));
  }

  async insertSession(s: SessionRow) { this.state.sessions.set(s.idHash, clone(s)); }
  async getSession(h: string) { const s = this.state.sessions.get(h); return s ? clone(s) : null; }
  async touchSession(h: string, at: Date) { const s = this.state.sessions.get(h); if (s) s.lastSeenAt = at; }
  async revokeSession(h: string, at: Date) { const s = this.state.sessions.get(h); if (s && !s.revokedAt) s.revokedAt = at; }
  async revokeAllSessions(userId: string, at: Date) {
    let n = 0;
    for (const s of this.state.sessions.values()) if (s.userId === userId && !s.revokedAt) { s.revokedAt = at; n++; }
    return n;
  }

  async insertAudit(e: AuditEntry) { this.state.audit.push(clone(e)); }
  async listAudit(q: { userEmail?: string; actorId?: string; type?: AuditEntry["type"]; page: number; pageSize: number }) {
    const all = this.state.audit
      .filter((e) => (!q.userEmail || e.subjectEmail === q.userEmail) && (!q.actorId || e.actorId === q.actorId) && (!q.type || e.type === q.type))
      .sort((a, b) => b.at.getTime() - a.at.getTime());
    return { items: clone(all.slice((q.page - 1) * q.pageSize, q.page * q.pageSize)), total: all.length };
  }

  async insertOutbox(e: { id: string; eventType: OutboxRow["eventType"]; payload: unknown; createdAt: Date }) {
    this.state.outbox.push({ ...clone(e), deliveredAt: null, attempts: 0 });
  }
  async claimOutbox(limit: number) { return clone(this.state.outbox.filter((o) => !o.deliveredAt).slice(0, limit)); }
  async markOutbox(id: string, delivered: boolean, at: Date) {
    const o = this.state.outbox.find((x) => x.id === id);
    if (!o) return;
    o.attempts += 1;
    if (delivered) o.deliveredAt = at;
  }

  async getPrincipalByName(name: string) { const p = this.state.principals.get(name); return p ? clone(p) : null; }
  async insertPrincipal(p: ServicePrincipal) { this.state.principals.set(p.name, clone(p)); }
}
