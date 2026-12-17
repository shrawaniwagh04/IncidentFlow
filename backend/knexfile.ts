import type { Knex } from "knex";

// Connection comes from the environment; no secrets in code.
// Migration files are module-prefixed, e.g. 20260101_access_control_create_user.ts
const config: Knex.Config = {
  client: "pg",
  connection: process.env.DATABASE_URL,
  migrations: { directory: "./migrations", extension: "ts" },
};

export default config;
