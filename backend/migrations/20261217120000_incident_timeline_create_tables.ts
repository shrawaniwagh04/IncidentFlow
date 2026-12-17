import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE timeline_entry (
      seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE, -- global monotonic cursor for polling (REQ-14)
      id uuid PRIMARY KEY,
      incident_id integer NOT NULL REFERENCES incident(id),
      kind text NOT NULL CHECK (kind IN ('system','note','correction')),
      event_type text,
      actor_id uuid REFERENCES "user"(id),
      occurred_at timestamptz NOT NULL,
      recorded_at timestamptz NOT NULL,
      body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
      payload jsonb,
      corrects_entry_id uuid,
      source_event_id text UNIQUE,
      CONSTRAINT timeline_entry_id_incident_uq UNIQUE (id, incident_id),
      -- a correction must point at an entry of the SAME incident
      CONSTRAINT timeline_entry_corrects_fk FOREIGN KEY (corrects_entry_id, incident_id) REFERENCES timeline_entry (id, incident_id),
      CONSTRAINT timeline_entry_correction_has_target CHECK ((kind = 'correction') = (corrects_entry_id IS NOT NULL)),
      CONSTRAINT timeline_entry_note_has_actor CHECK (kind = 'system' OR actor_id IS NOT NULL)
    );
    CREATE INDEX timeline_entry_order_idx ON timeline_entry (incident_id, occurred_at, seq);
    CREATE INDEX timeline_entry_poll_idx ON timeline_entry (incident_id, seq);
    CREATE INDEX timeline_entry_corrects_idx ON timeline_entry (corrects_entry_id);

    CREATE TABLE status_update (
      seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
      id uuid PRIMARY KEY,
      incident_id integer NOT NULL REFERENCES incident(id),
      actor_id uuid NOT NULL REFERENCES "user"(id),
      posted_at timestamptz NOT NULL,
      status_snapshot text NOT NULL CHECK (status_snapshot IN ('investigating','identified','mitigating','monitoring','resolved')),
      message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 2000),
      entry_id uuid NOT NULL REFERENCES timeline_entry(id)
    );
    CREATE INDEX status_update_incident_idx ON status_update (incident_id, posted_at);

    -- Events produced by this module (incident.status_update_posted); same shape as incident_outbox.
    CREATE TABLE timeline_outbox (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      event_id text NOT NULL UNIQUE,
      event_type text NOT NULL,
      incident_id integer NOT NULL REFERENCES incident(id),
      payload jsonb NOT NULL,
      created_at timestamptz NOT NULL,
      delivered_at timestamptz,
      attempts integer NOT NULL DEFAULT 0,
      next_attempt_at timestamptz NOT NULL
    );
    CREATE INDEX timeline_outbox_pending_idx ON timeline_outbox (incident_id, id) WHERE delivered_at IS NULL;

    -- Malformed events are parked here instead of blocking later events (REQ-3).
    CREATE TABLE timeline_dead_letter (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      at timestamptz NOT NULL,
      event jsonb NOT NULL,
      error text NOT NULL
    );

    -- Append-only (REQ-1): triggers hold even if the app role owns the tables.
    CREATE FUNCTION incident_timeline_deny_write() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION '% on % is not allowed (append-only)', TG_OP, TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
    END $$;
    CREATE TRIGGER timeline_entry_append_only BEFORE UPDATE OR DELETE ON timeline_entry
      FOR EACH ROW EXECUTE FUNCTION incident_timeline_deny_write();
    CREATE TRIGGER status_update_append_only BEFORE UPDATE OR DELETE ON status_update
      FOR EACH ROW EXECUTE FUNCTION incident_timeline_deny_write();
    CREATE TRIGGER timeline_dead_letter_append_only BEFORE UPDATE OR DELETE ON timeline_dead_letter
      FOR EACH ROW EXECUTE FUNCTION incident_timeline_deny_write();
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    DROP TABLE IF EXISTS status_update, timeline_entry, timeline_outbox, timeline_dead_letter CASCADE;
    DROP FUNCTION IF EXISTS incident_timeline_deny_write();
  `);
}
