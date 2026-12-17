import type { Knex } from "knex";
import { DuplicateServiceError, type Store } from "./store.js";
import type {
  CatalogAudit, Incident, IncidentChange, IncidentPatch, NewIncident, OutboxRow, Service, Severity, SeverityKey,
} from "./types.js";

type Row = Record<string, any>;
const UNIQUE_VIOLATION = "23505";

const toSeverity = (r: Row): Severity => ({ key: r.key, description: r.description, updatedBy: r.updated_by, updatedAt: r.updated_at });
const toService = (r: Row): Service => ({ id: r.id, name: r.name, active: r.active, createdAt: r.created_at });
const toIncident = (r: Row): Incident => ({
  id: r.id, publicId: r.public_id, title: r.title, description: r.description, severity: r.severity, status: r.status,
  resolutionSummary: r.resolution_summary, commanderId: r.commander_id, declaredBy: r.declared_by,
  declaredAt: r.declared_at, resolvedAt: r.resolved_at, archivedAt: r.archived_at, version: r.version,
  createdAt: r.created_at, updatedAt: r.updated_at,
});
const toChange = (r: Row): IncidentChange => ({
  id: r.id, incidentId: r.incident_id, actorId: r.actor_id, at: r.at, type: r.type, before: r.before, after: r.after, reason: r.reason,
});
const toOutbox = (r: Row): OutboxRow => ({
  id: Number(r.id), eventId: r.event_id, eventType: r.event_type, incidentId: r.incident_id, payload: r.payload,
  createdAt: r.created_at, deliveredAt: r.delivered_at, attempts: r.attempts, nextAttemptAt: r.next_attempt_at,
});
const COLUMN: Record<keyof IncidentPatch, string> = {
  title: "title", description: "description", severity: "severity", status: "status",
  resolutionSummary: "resolution_summary", resolvedAt: "resolved_at", archivedAt: "archived_at",
};

/** PostgreSQL store. Parameterised queries only (security: no string-built SQL from user input). */
export class KnexStore implements Store {
  constructor(private db: Knex | Knex.Transaction) {}

  transaction<T>(fn: (tx: Store) => Promise<T>): Promise<T> {
    if ("commit" in this.db) return fn(this); // nested call reuses the surrounding transaction
    return (this.db as Knex).transaction((trx) => fn(new KnexStore(trx)));
  }

  async listSeverities() { return (await this.db("severity").orderBy("key")).map(toSeverity); }
  async updateSeverity(key: SeverityKey, description: string, by: string, at: Date) {
    const [r] = await this.db("severity").where({ key }).update({ description, updated_by: by, updated_at: at }).returning("*");
    return r ? toSeverity(r) : null;
  }

  async listServices(active?: boolean) {
    const q = this.db("service").orderByRaw("lower(name)");
    if (active !== undefined) q.where({ active });
    return (await q).map(toService);
  }
  async getServices(ids: number[]) {
    if (!ids.length) return [];
    return (await this.db("service").whereIn("id", ids)).map(toService);
  }
  async insertService(name: string, at: Date) {
    try {
      const [r] = await this.db("service").insert({ name, created_at: at }).returning("*");
      return toService(r);
    } catch (e) {
      if ((e as { code?: string }).code === UNIQUE_VIOLATION) throw new DuplicateServiceError();
      throw e;
    }
  }
  async updateService(id: number, patch: { name?: string; active?: boolean }) {
    try {
      const [r] = await this.db("service").where({ id }).update(patch).returning("*");
      return r ? toService(r) : null;
    } catch (e) {
      if ((e as { code?: string }).code === UNIQUE_VIOLATION) throw new DuplicateServiceError();
      throw e;
    }
  }
  async insertCatalogAudit(e: CatalogAudit) {
    await this.db("catalog_audit").insert({
      id: e.id, at: e.at, actor_id: e.actorId, subject: e.subject, subject_id: e.subjectId, action: e.action,
      before: JSON.stringify(e.before ?? null), after: JSON.stringify(e.after ?? null),
    });
  }
  async listCatalogAudit() {
    return (await this.db("catalog_audit").orderBy("seq")).map((r: Row): CatalogAudit => ({
      id: r.id, at: r.at, actorId: r.actor_id, subject: r.subject, subjectId: r.subject_id, action: r.action, before: r.before, after: r.after,
    }));
  }

  async insertIncident(i: NewIncident, serviceIds: number[], at: Date) {
    const [r] = await this.db("incident").insert({
      title: i.title, description: i.description, severity: i.severity, status: i.status, commander_id: i.commanderId,
      declared_by: i.declaredBy, declared_at: i.declaredAt, created_at: at, updated_at: at,
    }).returning("*");
    if (serviceIds.length) await this.db("incident_service").insert(serviceIds.map((service_id) => ({ incident_id: r.id, service_id })));
    return toIncident(r);
  }
  async getIncidentByPublicId(publicId: string) {
    const r = await this.db("incident").where({ public_id: publicId }).first();
    return r ? toIncident(r) : null;
  }
  async getIncidentById(id: number) {
    const r = await this.db("incident").where({ id }).first();
    return r ? toIncident(r) : null;
  }
  async getIncidentServices(incidentId: number) {
    return (await this.db("service").join("incident_service as s", "s.service_id", "service.id")
      .where("s.incident_id", incidentId).select("service.*").orderByRaw("lower(service.name)")).map(toService);
  }
  async updateIncident(id: number, patch: IncidentPatch, expectedVersion: number, at: Date) {
    const set: Row = { version: this.db.raw("version + 1"), updated_at: at };
    for (const [k, v] of Object.entries(patch)) set[COLUMN[k as keyof IncidentPatch]] = v;
    const [r] = await this.db("incident").where({ id, version: expectedVersion }).update(set).returning("*");
    return r ? toIncident(r) : null;
  }
  async setIncidentServices(incidentId: number, serviceIds: number[]) {
    await this.db("incident_service").where({ incident_id: incidentId }).delete();
    if (serviceIds.length) await this.db("incident_service").insert(serviceIds.map((service_id) => ({ incident_id: incidentId, service_id })));
  }

  async insertChange(c: IncidentChange) {
    await this.db("incident_change").insert({
      id: c.id, incident_id: c.incidentId, actor_id: c.actorId, at: c.at, type: c.type,
      before: JSON.stringify(c.before ?? null), after: JSON.stringify(c.after ?? null), reason: c.reason,
    });
  }
  async listChanges(incidentId: number) {
    return (await this.db("incident_change").where({ incident_id: incidentId }).orderBy("seq")).map(toChange);
  }
  async lastChange(incidentId: number) {
    const r = await this.db("incident_change").where({ incident_id: incidentId }).orderBy("seq", "desc").first();
    return r ? toChange(r) : null;
  }

  async insertOutbox(e: Omit<OutboxRow, "id" | "deliveredAt" | "attempts">) {
    await this.db("incident_outbox").insert({
      event_id: e.eventId, event_type: e.eventType, incident_id: e.incidentId, payload: JSON.stringify(e.payload),
      created_at: e.createdAt, next_attempt_at: e.nextAttemptAt,
    });
  }
  async claimOutbox(limit: number, now: Date) {
    const { rows } = await this.db.raw(
      `SELECT o.* FROM incident_outbox o
        WHERE o.delivered_at IS NULL AND o.next_attempt_at <= ?
          AND NOT EXISTS (SELECT 1 FROM incident_outbox p WHERE p.incident_id = o.incident_id AND p.delivered_at IS NULL AND p.id < o.id)
        ORDER BY o.id LIMIT ? FOR UPDATE OF o SKIP LOCKED`,
      [now, limit],
    );
    return (rows as Row[]).map(toOutbox);
  }
  async markOutbox(id: number, delivered: boolean, at: Date, nextAttemptAt: Date) {
    await this.db("incident_outbox").where({ id }).update({
      attempts: this.db.raw("attempts + 1"),
      ...(delivered ? { delivered_at: at } : { next_attempt_at: nextAttemptAt }),
    });
  }
  async outboxStats(now: Date) {
    const r = await this.db("incident_outbox").whereNull("delivered_at").count({ pending: "*" }).min({ oldest: "created_at" }).first();
    const oldest = r?.oldest ? new Date(r.oldest as string | Date) : null;
    return { pending: Number(r?.pending ?? 0), oldestAgeMs: oldest ? Math.max(0, now.getTime() - oldest.getTime()) : 0 };
  }
}
