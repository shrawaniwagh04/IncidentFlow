import { DuplicateServiceError, type Store } from "./store.js";
import {
  SEVERITY_KEYS, type CatalogAudit, type Incident, type IncidentChange, type IncidentPatch, type NewIncident,
  type OutboxRow, type Service, type Severity, type SeverityKey,
} from "./types.js";

interface State {
  severities: Map<SeverityKey, Severity>;
  services: Map<number, Service>;
  incidents: Map<number, Incident>;
  incidentServices: Map<number, number[]>;
  changes: IncidentChange[];
  catalogAudit: CatalogAudit[];
  outbox: OutboxRow[];
  seq: { incident: number; service: number; outbox: number };
}

const clone = <T>(v: T): T => structuredClone(v);

/** In-memory Store for tests. Transactions are serialised and rolled back by snapshot (sequences are not rolled back, like PostgreSQL). */
export class MemoryStore implements Store {
  private state: State;
  private inTx: boolean;
  private shared: { p: Promise<void> };

  constructor(shared?: { state: State; lock: { p: Promise<void> } }, inTx = false) {
    this.state = shared?.state ?? {
      severities: new Map(SEVERITY_KEYS.map((key) => [key, { key, description: `${key} default`, updatedBy: null, updatedAt: new Date(0) }])),
      services: new Map(), incidents: new Map(), incidentServices: new Map(), changes: [], catalogAudit: [], outbox: [],
      seq: { incident: 0, service: 0, outbox: 0 },
    };
    this.inTx = inTx;
    this.shared = shared?.lock ?? { p: Promise.resolve() };
  }

  async transaction<T>(fn: (tx: Store) => Promise<T>): Promise<T> {
    if (this.inTx) return fn(this);
    const prev = this.shared.p;
    let release!: () => void;
    this.shared.p = new Promise<void>((r) => (release = r));
    await prev;
    const { seq, ...rest } = this.state;
    const snapshot = clone(rest);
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
  get changeRows() { return this.state.changes; }
  get outboxRows() { return this.state.outbox; }
  get catalogAuditRows() { return this.state.catalogAudit; }

  async listSeverities() { return [...this.state.severities.values()].map(clone); }
  async updateSeverity(key: SeverityKey, description: string, by: string, at: Date) {
    const s = this.state.severities.get(key);
    if (!s) return null;
    Object.assign(s, { description, updatedBy: by, updatedAt: at });
    return clone(s);
  }

  async listServices(active?: boolean) {
    return [...this.state.services.values()]
      .filter((s) => active === undefined || s.active === active)
      .sort((a, b) => a.name.localeCompare(b.name)).map(clone);
  }
  async getServices(ids: number[]) { return ids.flatMap((id) => { const s = this.state.services.get(id); return s ? [clone(s)] : []; }); }
  private nameTaken(name: string, exceptId?: number) {
    return [...this.state.services.values()].some((s) => s.id !== exceptId && s.name.toLowerCase() === name.toLowerCase());
  }
  async insertService(name: string, at: Date) {
    if (this.nameTaken(name)) throw new DuplicateServiceError();
    const s: Service = { id: ++this.state.seq.service, name, active: true, createdAt: at };
    this.state.services.set(s.id, s);
    return clone(s);
  }
  async updateService(id: number, patch: { name?: string; active?: boolean }) {
    const s = this.state.services.get(id);
    if (!s) return null;
    if (patch.name !== undefined && this.nameTaken(patch.name, id)) throw new DuplicateServiceError();
    Object.assign(s, patch);
    return clone(s);
  }
  async insertCatalogAudit(e: CatalogAudit) { this.state.catalogAudit.push(clone(e)); }
  async listCatalogAudit() { return clone(this.state.catalogAudit); }

  async insertIncident(i: NewIncident, serviceIds: number[], at: Date) {
    const id = ++this.state.seq.incident;
    const inc: Incident = {
      ...i, id, publicId: `INC-${id}`, resolutionSummary: null, resolvedAt: null, archivedAt: null,
      version: 1, createdAt: at, updatedAt: at,
    };
    this.state.incidents.set(id, inc);
    this.state.incidentServices.set(id, [...serviceIds]);
    return clone(inc);
  }
  async getIncidentByPublicId(publicId: string) {
    for (const i of this.state.incidents.values()) if (i.publicId === publicId) return clone(i);
    return null;
  }
  async getIncidentById(id: number) { const i = this.state.incidents.get(id); return i ? clone(i) : null; }
  async getIncidentServices(incidentId: number) {
    return this.getServices(this.state.incidentServices.get(incidentId) ?? []);
  }
  async updateIncident(id: number, patch: IncidentPatch, expectedVersion: number, at: Date) {
    const i = this.state.incidents.get(id);
    if (!i || i.version !== expectedVersion) return null;
    Object.assign(i, patch, { version: i.version + 1, updatedAt: at });
    return clone(i);
  }
  async setIncidentServices(incidentId: number, serviceIds: number[]) {
    this.state.incidentServices.set(incidentId, [...serviceIds]);
  }

  async insertChange(c: IncidentChange) { this.state.changes.push(clone(c)); }
  async listChanges(incidentId: number) {
    return clone(this.state.changes.filter((c) => c.incidentId === incidentId));
  }
  async lastChange(incidentId: number) {
    const all = this.state.changes.filter((c) => c.incidentId === incidentId);
    return all.length ? clone(all[all.length - 1]!) : null;
  }

  async insertOutbox(e: Omit<OutboxRow, "id" | "deliveredAt" | "attempts">) {
    this.state.outbox.push({ ...clone(e), id: ++this.state.seq.outbox, deliveredAt: null, attempts: 0 });
  }
  async claimOutbox(limit: number, now: Date) {
    const heads = new Map<number, OutboxRow>();
    for (const r of this.state.outbox) if (!r.deliveredAt && !heads.has(r.incidentId)) heads.set(r.incidentId, r);
    return [...heads.values()].filter((r) => r.nextAttemptAt <= now).sort((a, b) => a.id - b.id).slice(0, limit).map(clone);
  }
  async markOutbox(id: number, delivered: boolean, at: Date, nextAttemptAt: Date) {
    const r = this.state.outbox.find((o) => o.id === id);
    if (!r) return;
    r.attempts++;
    if (delivered) r.deliveredAt = at; else r.nextAttemptAt = nextAttemptAt;
  }
  async outboxStats(now: Date) {
    const pending = this.state.outbox.filter((r) => !r.deliveredAt);
    const oldest = pending.reduce<number>((m, r) => Math.max(m, now.getTime() - r.createdAt.getTime()), 0);
    return { pending: pending.length, oldestAgeMs: oldest };
  }
}
