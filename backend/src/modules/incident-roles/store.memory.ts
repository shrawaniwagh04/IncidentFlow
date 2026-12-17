import { randomUUID } from "node:crypto";
import type { MemoryStore as LifecycleMemoryStore } from "../incident-lifecycle/store.memory.js";
import type { Incident, OutboxRow } from "../incident-lifecycle/types.js";
import { DuplicateResponderError, type RolesStore } from "./store.js";
import type { IncidentRef, ResponderRow, RoleChange } from "./types.js";

interface State { responders: ResponderRow[]; changes: RoleChange[] }
const clone = <T>(v: T): T => structuredClone(v);
const ref = (i: Incident): IncidentRef => ({ id: i.id, publicId: i.publicId, commanderId: i.commanderId, archivedAt: i.archivedAt });

/**
 * In-memory RolesStore for tests. It sits on lifecycle's MemoryStore so incident rows, the outbox and
 * transaction rollback are shared (the snapshot of this module's own state is taken inside that transaction).
 */
export class MemoryRolesStore implements RolesStore {
  constructor(
    private ls: LifecycleMemoryStore,
    private state: State = { responders: [], changes: [] },
    private inTx = false,
  ) {}

  get responderRows() { return this.state.responders; }
  get changeRows() { return this.state.changes; }

  // Test-only access to the lifecycle store's incident map (same package, same process).
  private incidents(): Map<number, Incident> { return (this.ls as unknown as { state: { incidents: Map<number, Incident> } }).state.incidents; }

  transaction<T>(fn: (tx: RolesStore) => Promise<T>): Promise<T> {
    if (this.inTx) return fn(this);
    return this.ls.transaction(async (ltx) => {
      const snapshot = clone(this.state);
      try {
        return await fn(new MemoryRolesStore(ltx as LifecycleMemoryStore, this.state, true));
      } catch (e) {
        Object.assign(this.state, snapshot);
        throw e;
      }
    });
  }

  async getIncident(publicId: string) {
    for (const i of this.incidents().values()) if (i.publicId === publicId) return ref(i);
    return null;
  }
  async lockIncident(id: number) { const i = this.incidents().get(id); return i ? ref(i) : null; }
  async setCommander(id: number, userId: string) {
    const i = this.incidents().get(id);
    if (i) i.commanderId = userId;
  }

  private active(incidentId: number) { return this.state.responders.filter((r) => r.incidentId === incidentId && !r.removedAt); }
  async listActiveResponders(incidentId: number) { return clone(this.active(incidentId)); }
  async getActiveResponder(incidentId: number, userId: string) {
    const r = this.active(incidentId).find((x) => x.userId === userId);
    return r ? clone(r) : null;
  }
  async insertResponder(r: ResponderRow) {
    if (this.active(r.incidentId).some((x) => x.userId === r.userId)) throw new DuplicateResponderError();
    this.state.responders.push({ ...clone(r), id: r.id || randomUUID() });
  }
  async closeResponder(incidentId: number, userId: string, by: string, at: Date) {
    const r = this.active(incidentId).find((x) => x.userId === userId);
    if (!r) return false;
    r.removedBy = by; r.removedAt = at;
    return true;
  }
  async setLabel(incidentId: number, userId: string, label: string | null) {
    const r = this.active(incidentId).find((x) => x.userId === userId);
    if (r) r.label = label;
  }

  async insertRoleChange(c: RoleChange) { this.state.changes.push(clone(c)); }
  async listRoleChanges(incidentId: number) { return clone(this.state.changes.filter((c) => c.incidentId === incidentId)); }

  insertOutbox(e: Omit<OutboxRow, "id" | "deliveredAt" | "attempts">) { return this.ls.insertOutbox(e); }
}
