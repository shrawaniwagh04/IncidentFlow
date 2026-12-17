import type { MemoryStore as LifecycleMemoryStore } from "../incident-lifecycle/store.memory.js";
import { SEVERITY_KEYS, type Incident, type Service, type Severity, type SeverityKey } from "../incident-lifecycle/types.js";
import { parseIdQuery } from "./search.js";
import type { VisibilityStore } from "./store.js";
import { STATUS_RANK, type DashboardData, type ListFilter, type RowData, type Svc, type VersionToken } from "./types.js";

interface LifecycleState {
  incidents: Map<number, Incident>;
  incidentServices: Map<number, number[]>;
  services: Map<number, Service>;
  severities: Map<SeverityKey, Severity>;
}

const toRow = (i: Incident): RowData => ({
  id: i.id, publicId: i.publicId, title: i.title, severity: i.severity, status: i.status, commanderId: i.commanderId,
  declaredAt: i.declaredAt, updatedAt: i.updatedAt, resolvedAt: i.resolvedAt, archivedAt: i.archivedAt, version: i.version,
});

/** In-memory read model for tests. It reads the lifecycle MemoryStore's state (same package, same process), like MemoryRolesStore. */
export class MemoryVisibilityStore implements VisibilityStore {
  constructor(private ls: LifecycleMemoryStore) {}
  private get s(): LifecycleState { return (this.ls as unknown as { state: LifecycleState }).state; }
  private all(): Incident[] { return [...this.s.incidents.values()]; }

  async dashboard(since: Date, resolvedMax: number): Promise<DashboardData> {
    const live = this.all().filter((i) => !i.archivedAt);
    const active = live.filter((i) => i.status !== "resolved")
      .sort((a, b) => a.severity.localeCompare(b.severity) || a.declaredAt.getTime() - b.declaredAt.getTime() || a.id - b.id);
    const resolvedRecent = live.filter((i) => i.status === "resolved" && i.resolvedAt && i.resolvedAt >= since)
      .sort((a, b) => b.resolvedAt!.getTime() - a.resolvedAt!.getTime() || b.id - a.id).slice(0, resolvedMax);
    const counts = Object.fromEntries(SEVERITY_KEYS.map((k) => [k, 0])) as Record<SeverityKey, number>;
    for (const i of active) counts[i.severity]++;
    return { active: active.map(toRow), resolvedRecent: resolvedRecent.map(toRow), counts };
  }

  async list(f: ListFilter) {
    const idHit = f.q ? parseIdQuery(f.q) : null;
    const needle = f.q?.toLowerCase();
    let rows = this.all().filter((i) => {
      if (!f.includeArchived && i.archivedAt) return false;
      if (f.status?.length && !f.status.includes(i.status)) return false;
      if (f.severity?.length && !f.severity.includes(i.severity)) return false;
      if (f.serviceIds?.length && !(this.s.incidentServices.get(i.id) ?? []).some((id) => f.serviceIds!.includes(id))) return false;
      if (f.commanderId && i.commanderId !== f.commanderId) return false;
      if (f.from && i.declaredAt < f.from) return false;
      if (f.to && i.declaredAt > f.to) return false;
      if (needle && !(i.title.toLowerCase().includes(needle) || i.description.toLowerCase().includes(needle) || i.publicId === idHit)) return false;
      return true;
    });
    const key = (i: Incident) => f.sort.field === "severity" ? i.severity : f.sort.field === "status" ? STATUS_RANK[i.status] : i.declaredAt.getTime();
    const dir = f.sort.desc ? -1 : 1;
    rows = rows.sort((a, b) => {
      if (idHit) { const d = Number(b.publicId === idHit) - Number(a.publicId === idHit); if (d) return d; }
      const ka = key(a), kb = key(b);
      const c = ka < kb ? -1 : ka > kb ? 1 : 0;
      return c * dir || b.declaredAt.getTime() - a.declaredAt.getTime() || b.id - a.id;
    });
    return { rows: rows.slice((f.page - 1) * f.pageSize, f.page * f.pageSize).map(toRow), total: rows.length };
  }

  async servicesFor(incidentIds: number[]) {
    const out = new Map<number, Svc[]>();
    for (const id of incidentIds) {
      const svcs = (this.s.incidentServices.get(id) ?? []).flatMap((sid) => { const x = this.s.services.get(sid); return x ? [{ id: x.id, name: x.name }] : []; });
      out.set(id, svcs.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase())));
    }
    return out;
  }

  async severityDescriptions() {
    return Object.fromEntries([...this.s.severities.values()].map((v) => [v.key, v.description])) as Record<SeverityKey, string>;
  }

  async getVersion(publicId: string): Promise<VersionToken | null> {
    const i = this.all().find((x) => x.publicId === publicId);
    return i ? { version: i.version, updatedAt: i.updatedAt, archivedAt: i.archivedAt } : null;
  }
}
