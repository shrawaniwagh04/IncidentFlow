import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE incident_responder (
      id uuid PRIMARY KEY,
      incident_id integer NOT NULL REFERENCES incident(id),
      user_id uuid NOT NULL REFERENCES "user"(id),
      label text CHECK (char_length(label) BETWEEN 1 AND 40),
      added_by uuid NOT NULL REFERENCES "user"(id),
      added_at timestamptz NOT NULL,
      removed_by uuid REFERENCES "user"(id),
      removed_at timestamptz,
      CONSTRAINT incident_responder_removal_pair CHECK ((removed_by IS NULL) = (removed_at IS NULL))
    );
    -- A user is on an incident at most once at a time; removed rows are kept as history and the user can be re-added.
    CREATE UNIQUE INDEX incident_responder_active_uq ON incident_responder (incident_id, user_id) WHERE removed_at IS NULL;
    CREATE INDEX incident_responder_active_idx ON incident_responder (incident_id) WHERE removed_at IS NULL;

    CREATE TABLE role_change (
      seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE, -- stable order when timestamps tie
      id uuid PRIMARY KEY,
      incident_id integer NOT NULL REFERENCES incident(id),
      actor_id uuid NOT NULL REFERENCES "user"(id),
      at timestamptz NOT NULL,
      type text NOT NULL CHECK (type IN ('commander_changed','responder_added','responder_removed','label_changed')),
      subject_user_id uuid NOT NULL REFERENCES "user"(id),
      before jsonb,
      after jsonb,
      note text CHECK (char_length(note) <= 500)
    );
    CREATE INDEX role_change_incident_idx ON role_change (incident_id, seq); -- history is read in seq order

    -- Append-only (REQ-11): trigger, so it holds even if the app role owns the table.
    CREATE FUNCTION incident_roles_deny_write() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION '% on % is not allowed (append-only)', TG_OP, TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
    END $$;
    CREATE TRIGGER role_change_append_only BEFORE UPDATE OR DELETE ON role_change
      FOR EACH ROW EXECUTE FUNCTION incident_roles_deny_write();
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    DROP TABLE IF EXISTS role_change, incident_responder CASCADE;
    DROP FUNCTION IF EXISTS incident_roles_deny_write();
  `);
}
