import type { Knex } from "knex";
import { SEVERITY_KEYS, STATUSES } from "../incident-lifecycle/types.js";

export interface SeedOptions {
  /** Existing user ids to use as commanders and declarers (at least one). */
  userIds: string[];
  count?: number;
  services?: number;
  now?: Date;
}

/**
 * Seed script for load and index tests (T-6): `count` incidents (default 200) over `services` services (default 5),
 * all 4 severities and all statuses, spread over 60 days, exactly one archived. Deterministic (no randomness) so runs compare.
 * Writes straight to the lifecycle tables: this is test/demo data, never run by the app.
 */
export async function seedIncidents(db: Knex, o: SeedOptions): Promise<{ serviceIds: number[]; incidentIds: number[] }> {
  const count = o.count ?? 200;
  const now = (o.now ?? new Date()).getTime();
  const tag = Date.now().toString(36);
  const svcRows = await db("service").insert(Array.from({ length: o.services ?? 5 }, (_, i) => ({ name: `Seed ${tag} ${i + 1}` }))).returning("id");
  const serviceIds = svcRows.map((r: { id: number }) => r.id);
  const rows = Array.from({ length: count }, (_, i) => {
    const declared = new Date(now - ((i * 7919) % (60 * 24 * 60)) * 60_000); // spread over 60 days, minute resolution
    const status = STATUSES[i % STATUSES.length]!;
    const updated = new Date(Math.min(now, declared.getTime() + ((i * 104729) % 600) * 60_000));
    return {
      title: `Seeded incident ${i + 1}${i % 9 === 0 ? " timeout" : ""}`, description: i % 5 === 0 ? "Gateway timeout upstream" : "",
      severity: SEVERITY_KEYS[i % SEVERITY_KEYS.length]!, status,
      resolution_summary: status === "resolved" ? "Seeded fix" : null,
      commander_id: o.userIds[i % o.userIds.length]!, declared_by: o.userIds[0]!, declared_at: declared,
      resolved_at: status === "resolved" ? updated : null, archived_at: i === count - 1 ? updated : null,
      created_at: declared, updated_at: updated,
    };
  });
  const incidentIds: number[] = [];
  for (let at = 0; at < rows.length; at += 100) {
    const out = await db("incident").insert(rows.slice(at, at + 100)).returning("id");
    incidentIds.push(...out.map((r: { id: number }) => r.id));
  }
  const links = incidentIds.flatMap((id, i) => {
    const first = serviceIds[i % serviceIds.length]!;
    const second = serviceIds[(i + 2) % serviceIds.length]!;
    return i % 3 === 0 && second !== first ? [{ incident_id: id, service_id: first }, { incident_id: id, service_id: second }] : [{ incident_id: id, service_id: first }];
  });
  for (let at = 0; at < links.length; at += 500) await db("incident_service").insert(links.slice(at, at + 500));
  return { serviceIds, incidentIds };
}
