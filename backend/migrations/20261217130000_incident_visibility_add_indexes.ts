import type { Knex } from "knex";

/**
 * incident-visibility adds indexes only (no tables, nothing is written by this module).
 * Trigram search indexes need the pg_trgm extension; if the role cannot create it, they are skipped with a notice
 * and search falls back to a sequential scan (fine at v1 volumes: hundreds to low thousands of incidents).
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE INDEX incident_visibility_status_sev_declared_idx ON incident (status, severity, declared_at);
    CREATE INDEX incident_visibility_commander_status_idx ON incident (commander_id, status);
    CREATE INDEX incident_visibility_not_archived_idx ON incident (declared_at) WHERE archived_at IS NULL;
    CREATE INDEX incident_visibility_resolved_idx ON incident (resolved_at) WHERE status = 'resolved' AND archived_at IS NULL;
    CREATE INDEX incident_visibility_updated_idx ON incident (updated_at);
    CREATE INDEX incident_visibility_service_incident_idx ON incident_service (service_id, incident_id);

    DO $$
    BEGIN
      CREATE EXTENSION IF NOT EXISTS pg_trgm;
      CREATE INDEX incident_visibility_title_trgm_idx ON incident USING gin (title gin_trgm_ops);
      CREATE INDEX incident_visibility_description_trgm_idx ON incident USING gin (description gin_trgm_ops);
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'incident-visibility: trigram search indexes skipped (%)', SQLERRM;
    END $$;
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    DROP INDEX IF EXISTS incident_visibility_status_sev_declared_idx, incident_visibility_commander_status_idx,
      incident_visibility_not_archived_idx, incident_visibility_resolved_idx, incident_visibility_updated_idx,
      incident_visibility_service_incident_idx, incident_visibility_title_trgm_idx, incident_visibility_description_trgm_idx;
  `);
}
