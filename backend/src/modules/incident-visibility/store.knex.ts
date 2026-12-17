import type { Knex } from "knex";
import { SEVERITY_KEYS, type SeverityKey } from "../incident-lifecycle/types.js";
import { escapeLike, parseIdQuery } from "./search.js";
import type { VisibilityStore } from "./store.js";
import type { DashboardData, ListFilter, RowData, Svc, VersionToken } from "./types.js";

type Row = Record<string, any>;
const COLUMNS = ["i.id", "i.public_id", "i.title", "i.severity", "i.status", "i.commander_id", "i.declared_at", "i.updated_at", "i.resolved_at", "i.archived_at", "i.version"];
const toRow = (r: Row): RowData => ({
  id: r.id, publicId: r.public_id, title: r.title, severity: r.severity, status: r.status, commanderId: r.commander_id,
  declaredAt: r.declared_at, updatedAt: r.updated_at, resolvedAt: r.resolved_at, archivedAt: r.archived_at, version: r.version,
});
// Same order as STATUS_RANK; a constant CASE so no user input reaches the SQL text.
const STATUS_ORDER = "CASE i.status WHEN 'investigating' THEN 1 WHEN 'identified' THEN 2 WHEN 'mitigating' THEN 3 WHEN 'monitoring' THEN 4 ELSE 5 END";

/** PostgreSQL read model. Every user-supplied value is a bound parameter. */
export class KnexVisibilityStore implements VisibilityStore {
  constructor(private db: Knex) {}

  async dashboard(since: Date, resolvedMax: number): Promise<DashboardData> {
    const [active, resolved] = await Promise.all([
      this.db("incident as i").select(COLUMNS).whereNull("i.archived_at").whereNot("i.status", "resolved")
        .orderBy([{ column: "i.severity" }, { column: "i.declared_at" }, { column: "i.id" }]),
      this.db("incident as i").select(COLUMNS).whereNull("i.archived_at").where("i.status", "resolved").where("i.resolved_at", ">=", since)
        .orderBy([{ column: "i.resolved_at", order: "desc" }, { column: "i.id", order: "desc" }]).limit(resolvedMax),
    ]);
    const counts = Object.fromEntries(SEVERITY_KEYS.map((k) => [k, 0])) as Record<SeverityKey, number>;
    for (const r of active) counts[r.severity as SeverityKey]++;
    return { active: active.map(toRow), resolvedRecent: resolved.map(toRow), counts };
  }

  private filtered(f: ListFilter): Knex.QueryBuilder {
    const q = this.db("incident as i");
    if (!f.includeArchived) q.whereNull("i.archived_at");
    if (f.status?.length) q.whereIn("i.status", f.status);
    if (f.severity?.length) q.whereIn("i.severity", f.severity);
    if (f.serviceIds?.length) {
      q.whereExists(this.db("incident_service as s").select(this.db.raw("1")).whereRaw("s.incident_id = i.id").whereIn("s.service_id", f.serviceIds));
    }
    if (f.commanderId) q.where("i.commander_id", f.commanderId);
    if (f.from) q.where("i.declared_at", ">=", f.from);
    if (f.to) q.where("i.declared_at", "<=", f.to);
    if (f.q) {
      const like = `%${escapeLike(f.q)}%`;
      const id = parseIdQuery(f.q);
      q.where((w) => {
        w.whereRaw("i.title ILIKE ? ESCAPE '\\'", [like]).orWhereRaw("i.description ILIKE ? ESCAPE '\\'", [like]);
        if (id) w.orWhere("i.public_id", id);
      });
    }
    return q;
  }

  async list(f: ListFilter): Promise<{ rows: RowData[]; total: number }> {
    const idHit = f.q ? parseIdQuery(f.q) : null;
    const page = this.filtered(f).select(COLUMNS);
    if (idHit) page.orderByRaw("(i.public_id = ?) DESC", [idHit]); // the exact id match comes first
    const dir = f.sort.desc ? "desc" : "asc";
    if (f.sort.field === "severity") page.orderBy("i.severity", dir);
    else if (f.sort.field === "status") page.orderByRaw(`${STATUS_ORDER} ${f.sort.desc ? "DESC" : "ASC"}`);
    else page.orderBy("i.declared_at", dir);
    page.orderBy("i.declared_at", "desc").orderBy("i.id", "desc"); // stable, deterministic ties
    page.limit(f.pageSize).offset((f.page - 1) * f.pageSize);
    const [rows, [count]] = await Promise.all([page, this.filtered(f).count({ n: "*" })]);
    return { rows: rows.map(toRow), total: Number(count?.n ?? 0) };
  }

  async servicesFor(incidentIds: number[]) {
    const out = new Map<number, Svc[]>();
    if (!incidentIds.length) return out;
    const rows = await this.db("incident_service as l").join("service as s", "s.id", "l.service_id")
      .select("l.incident_id", "s.id", "s.name").whereIn("l.incident_id", incidentIds).orderByRaw("lower(s.name)");
    for (const r of rows) out.set(r.incident_id, [...(out.get(r.incident_id) ?? []), { id: r.id, name: r.name }]);
    return out;
  }

  async severityDescriptions() {
    const rows = await this.db("severity").select("key", "description");
    return Object.fromEntries(rows.map((r: Row) => [r.key, r.description])) as Record<SeverityKey, string>;
  }

  async getVersion(publicId: string): Promise<VersionToken | null> {
    const r = await this.db("incident").select("version", "updated_at", "archived_at").where({ public_id: publicId }).first();
    return r ? { version: r.version, updatedAt: r.updated_at, archivedAt: r.archived_at } : null;
  }
}
