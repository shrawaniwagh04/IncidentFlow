import type { Knex } from "knex";
import { KnexStore as LifecycleStore } from "../incident-lifecycle/store.knex.js";
import type { OutboxRow } from "../incident-lifecycle/types.js";
import { DuplicateResponderError, type RolesStore } from "./store.js";
import type { IncidentRef, ResponderRow, RoleChange } from "./types.js";

type Row = Record<string, any>;
const UNIQUE_VIOLATION = "23505";

const toRef = (r: Row): IncidentRef => ({ id: r.id, publicId: r.public_id, commanderId: r.commander_id, archivedAt: r.archived_at });
const toResponder = (r: Row): ResponderRow => ({
  id: r.id, incidentId: r.incident_id, userId: r.user_id, label: r.label, addedBy: r.added_by, addedAt: r.added_at,
  removedBy: r.removed_by, removedAt: r.removed_at,
});
const toChange = (r: Row): RoleChange => ({
  id: r.id, incidentId: r.incident_id, actorId: r.actor_id, at: r.at, type: r.type, subjectUserId: r.subject_user_id,
  before: r.before, after: r.after, note: r.note,
});

/** PostgreSQL store. Parameterised queries only. */
export class KnexRolesStore implements RolesStore {
  constructor(private db: Knex | Knex.Transaction) {}

  transaction<T>(fn: (tx: RolesStore) => Promise<T>): Promise<T> {
    if ("commit" in this.db) return fn(this);
    return (this.db as Knex).transaction((trx) => fn(new KnexRolesStore(trx)));
  }

  async getIncident(publicId: string) {
    const r = await this.db("incident").where({ public_id: publicId }).first();
    return r ? toRef(r) : null;
  }
  async lockIncident(id: number) {
    const r = await this.db("incident").where({ id }).forUpdate().first();
    return r ? toRef(r) : null;
  }
  async setCommander(id: number, userId: string) {
    await this.db("incident").where({ id }).update({ commander_id: userId });
  }

  async listActiveResponders(incidentId: number) {
    return (await this.db("incident_responder").where({ incident_id: incidentId }).whereNull("removed_at").orderBy("added_at").orderBy("id")).map(toResponder);
  }
  async getActiveResponder(incidentId: number, userId: string) {
    const r = await this.db("incident_responder").where({ incident_id: incidentId, user_id: userId }).whereNull("removed_at").first();
    return r ? toResponder(r) : null;
  }
  async insertResponder(r: ResponderRow) {
    try {
      await this.db("incident_responder").insert({
        id: r.id, incident_id: r.incidentId, user_id: r.userId, label: r.label, added_by: r.addedBy, added_at: r.addedAt,
      });
    } catch (e) {
      if ((e as { code?: string }).code === UNIQUE_VIOLATION) throw new DuplicateResponderError();
      throw e;
    }
  }
  async closeResponder(incidentId: number, userId: string, by: string, at: Date) {
    const n = await this.db("incident_responder").where({ incident_id: incidentId, user_id: userId }).whereNull("removed_at")
      .update({ removed_by: by, removed_at: at });
    return n > 0;
  }
  async setLabel(incidentId: number, userId: string, label: string | null) {
    await this.db("incident_responder").where({ incident_id: incidentId, user_id: userId }).whereNull("removed_at").update({ label });
  }

  async insertRoleChange(c: RoleChange) {
    await this.db("role_change").insert({
      id: c.id, incident_id: c.incidentId, actor_id: c.actorId, at: c.at, type: c.type, subject_user_id: c.subjectUserId,
      before: JSON.stringify(c.before ?? null), after: JSON.stringify(c.after ?? null), note: c.note,
    });
  }
  async listRoleChanges(incidentId: number) {
    return (await this.db("role_change").where({ incident_id: incidentId }).orderBy("seq")).map(toChange);
  }

  insertOutbox(e: Omit<OutboxRow, "id" | "deliveredAt" | "attempts">) {
    return new LifecycleStore(this.db).insertOutbox(e);
  }
}
