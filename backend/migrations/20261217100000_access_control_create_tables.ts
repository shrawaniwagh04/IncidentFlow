import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE "user" (
      id uuid PRIMARY KEY,
      email text NOT NULL,
      display_name text NOT NULL,
      role text NOT NULL CHECK (role IN ('admin','responder','stakeholder')),
      status text NOT NULL CHECK (status IN ('invited','active','deactivated')),
      idp_subject text,
      invited_by uuid REFERENCES "user"(id),
      created_at timestamptz NOT NULL,
      last_login_at timestamptz,
      version integer NOT NULL DEFAULT 1,
      updated_at timestamptz NOT NULL,
      invite_email_status text CHECK (invite_email_status IN ('sent','failed'))
    );
    CREATE UNIQUE INDEX user_email_lower_uq ON "user" (lower(email));
    CREATE UNIQUE INDEX user_idp_subject_uq ON "user" (idp_subject) WHERE idp_subject IS NOT NULL;

    CREATE TABLE session (
      id_hash text PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES "user"(id),
      created_at timestamptz NOT NULL,
      last_seen_at timestamptz NOT NULL,
      expires_at timestamptz NOT NULL,
      revoked_at timestamptz
    );
    CREATE INDEX session_user_id_idx ON session (user_id);

    CREATE TABLE auth_audit (
      id uuid PRIMARY KEY,
      at timestamptz NOT NULL,
      actor_id uuid,
      subject_email text,
      type text NOT NULL,
      before jsonb,
      after jsonb,
      detail text,
      via text
    );
    CREATE INDEX auth_audit_at_idx ON auth_audit (at DESC);
    CREATE INDEX auth_audit_subject_idx ON auth_audit (subject_email);

    CREATE TABLE access_control_outbox (
      id uuid PRIMARY KEY,
      event_type text NOT NULL,
      payload jsonb NOT NULL,
      created_at timestamptz NOT NULL,
      delivered_at timestamptz,
      attempts integer NOT NULL DEFAULT 0
    );
    CREATE INDEX access_control_outbox_pending_idx ON access_control_outbox (created_at) WHERE delivered_at IS NULL;

    CREATE TABLE service_principal (
      id uuid PRIMARY KEY,
      name text NOT NULL UNIQUE,
      secret_ref text NOT NULL,
      active boolean NOT NULL DEFAULT true
    );

    -- Append-only and no-delete are enforced in the database itself, whatever role the app uses.
    CREATE FUNCTION access_control_forbid_change() RETURNS trigger AS $$
    BEGIN
      RAISE EXCEPTION '% on % is not allowed', TG_OP, TG_TABLE_NAME USING ERRCODE = '42501';
    END;
    $$ LANGUAGE plpgsql;
    CREATE TRIGGER auth_audit_append_only BEFORE UPDATE OR DELETE ON auth_audit
      FOR EACH ROW EXECUTE FUNCTION access_control_forbid_change();
    CREATE TRIGGER user_no_delete BEFORE DELETE ON "user"
      FOR EACH ROW EXECUTE FUNCTION access_control_forbid_change();
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    DROP TABLE IF EXISTS service_principal, access_control_outbox, auth_audit, session, "user" CASCADE;
    DROP FUNCTION IF EXISTS access_control_forbid_change();
  `);
}
