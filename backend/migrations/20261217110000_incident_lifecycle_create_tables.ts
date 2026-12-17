import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE severity (
      key text PRIMARY KEY CHECK (key IN ('SEV1','SEV2','SEV3','SEV4')),
      description text NOT NULL CHECK (char_length(description) BETWEEN 1 AND 500),
      updated_by uuid REFERENCES "user"(id),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    INSERT INTO severity (key, description) VALUES
      ('SEV1', 'Critical: major outage or data loss affecting most users'),
      ('SEV2', 'High: a major feature is down or badly degraded for many users'),
      ('SEV3', 'Medium: partial degradation or a workaround exists'),
      ('SEV4', 'Low: minor issue with little or no user impact');

    CREATE TABLE service (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
      active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX service_name_lower_uq ON service (lower(name));

    CREATE TABLE catalog_audit (
      seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE, -- stable order when timestamps tie
      id uuid PRIMARY KEY,
      at timestamptz NOT NULL,
      actor_id uuid NOT NULL REFERENCES "user"(id),
      subject text NOT NULL CHECK (subject IN ('service','severity')),
      subject_id text NOT NULL,
      action text NOT NULL,
      before jsonb,
      after jsonb
    );

    CREATE TABLE incident (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      public_id text GENERATED ALWAYS AS ('INC-' || id::text) STORED NOT NULL,
      title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
      description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 10000),
      severity text NOT NULL REFERENCES severity(key),
      status text NOT NULL CHECK (status IN ('investigating','identified','mitigating','monitoring','resolved')),
      resolution_summary text CHECK (char_length(resolution_summary) <= 2000),
      commander_id uuid NOT NULL REFERENCES "user"(id),
      declared_by uuid NOT NULL REFERENCES "user"(id),
      declared_at timestamptz NOT NULL,
      resolved_at timestamptz,
      archived_at timestamptz,
      version integer NOT NULL DEFAULT 1,
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL,
      CONSTRAINT incident_resolved_has_summary CHECK (status <> 'resolved' OR resolution_summary IS NOT NULL)
    );
    CREATE UNIQUE INDEX incident_public_id_uq ON incident (public_id);
    CREATE INDEX incident_status_severity_idx ON incident (status, severity);
    CREATE INDEX incident_archived_at_idx ON incident (archived_at);
    CREATE INDEX incident_commander_idx ON incident (commander_id);

    CREATE TABLE incident_service (
      incident_id integer NOT NULL REFERENCES incident(id),
      service_id integer NOT NULL REFERENCES service(id),
      PRIMARY KEY (incident_id, service_id)
    );
    CREATE INDEX incident_service_service_idx ON incident_service (service_id);

    CREATE TABLE incident_change (
      seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE, -- stable order when timestamps tie
      id uuid PRIMARY KEY,
      incident_id integer NOT NULL REFERENCES incident(id),
      actor_id uuid NOT NULL REFERENCES "user"(id),
      at timestamptz NOT NULL,
      type text NOT NULL CHECK (type IN ('declared','severity','status','edit','resolve','reopen','archive','unarchive')),
      before jsonb,
      after jsonb,
      reason text
    );
    CREATE INDEX incident_change_incident_idx ON incident_change (incident_id, seq);

    CREATE TABLE incident_outbox (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      event_id uuid NOT NULL UNIQUE,
      event_type text NOT NULL,
      incident_id integer NOT NULL REFERENCES incident(id),
      payload jsonb NOT NULL,
      created_at timestamptz NOT NULL,
      delivered_at timestamptz,
      attempts integer NOT NULL DEFAULT 0,
      next_attempt_at timestamptz NOT NULL
    );
    CREATE INDEX incident_outbox_pending_idx ON incident_outbox (incident_id, id) WHERE delivered_at IS NULL;

    -- Append-only (REQ-10, REQ-12): enforced by triggers so it holds even if the app role owns the tables.
    CREATE FUNCTION incident_lifecycle_deny_write() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION '% on % is not allowed (append-only)', TG_OP, TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
    END $$;
    CREATE TRIGGER incident_change_append_only BEFORE UPDATE OR DELETE ON incident_change
      FOR EACH ROW EXECUTE FUNCTION incident_lifecycle_deny_write();
    CREATE TRIGGER catalog_audit_append_only BEFORE UPDATE OR DELETE ON catalog_audit
      FOR EACH ROW EXECUTE FUNCTION incident_lifecycle_deny_write();
    CREATE TRIGGER incident_no_delete BEFORE DELETE ON incident
      FOR EACH ROW EXECUTE FUNCTION incident_lifecycle_deny_write();
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    DROP TABLE IF EXISTS incident_outbox, incident_change, incident_service, incident, catalog_audit, service, severity CASCADE;
    DROP FUNCTION IF EXISTS incident_lifecycle_deny_write();
  `);
}
