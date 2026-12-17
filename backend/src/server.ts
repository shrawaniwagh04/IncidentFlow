import knex from "knex";
import { createApp } from "./app.js";
import { KnexStore as LifecycleStore } from "./modules/incident-lifecycle/store.knex.js";
import { KnexRolesStore } from "./modules/incident-roles/store.knex.js";
import { KnexVisibilityStore } from "./modules/incident-visibility/store.knex.js";
import { startOutboxWorker as startLifecycleOutbox } from "./modules/incident-lifecycle/index.js";
import { createConsumer } from "./modules/incident-timeline/consumer.js";
import { Metrics as TimelineMetrics } from "./modules/incident-timeline/metrics.js";
import { KnexStore as TimelineStore } from "./modules/incident-timeline/store.knex.js";
import { ConsoleEmailSender } from "./modules/access-control/email.js";
import { OidcAdapter } from "./modules/access-control/idp.js";
import type { Runtime } from "./modules/access-control/runtime.js";
import { createLogger } from "./modules/access-control/scrub.js";
import { loadConfig } from "./modules/access-control/config.js";
import { KnexStore } from "./modules/access-control/store.knex.js";
import { seedInitialAdmin } from "./modules/access-control/userService.js";

async function main() {
  const config = loadConfig(process.env); // fails fast; messages name variables, never values
  const db = knex({ client: "pg", connection: config.databaseUrl });
  const secrets = [config.cookieSecret, config.oidc?.clientSecret ?? ""];
  const rt: Runtime = {
    store: new KnexStore(db),
    config: {
      appBaseUrl: config.appBaseUrl, cookieSecret: config.cookieSecret, cookieSecure: config.cookieSecure,
      sessionIdleMs: config.sessionIdleMs, sessionAbsoluteMs: config.sessionAbsoluteMs,
      devIdentityStub: config.devIdentityStub, providerName: config.oidc?.providerName ?? "SSO",
    },
    clock: () => new Date(),
    idp: config.oidc ? new OidcAdapter(config.oidc) : null,
    email: new ConsoleEmailSender(), // provider not chosen yet (docs/CONTEXT.md §6)
    secrets: (ref) => process.env[ref],
    log: createLogger(secrets),
  };
  if (config.initialAdminEmail) await seedInitialAdmin(rt, config.initialAdminEmail);

  const port = Number(process.env.PORT ?? 3000);
  const lifecycleStore = new LifecycleStore(db);
  const timelineStore = new TimelineStore(db);
  // The lifecycle outbox worker feeds the timeline consumer. When slack-integration/jira-integration exist, wrap the handlers in one fan-out
  // (a row is acked only when the handler resolves). Status-update events wait in timeline_outbox until Slack starts its own worker.
  const consumer = createConsumer({ store: timelineStore, incidents: lifecycleStore, clock: () => new Date(), log: rt.log, metrics: new TimelineMetrics() });
  startLifecycleOutbox(lifecycleStore, (e) => consumer(e), rt.log);
  createApp({
    accessControl: rt,
    incidentLifecycle: { store: lifecycleStore, log: rt.log },
    incidentTimeline: { store: timelineStore, incidents: lifecycleStore, log: rt.log },
    incidentVisibility: { store: new KnexVisibilityStore(db), log: rt.log },
  }).listen(port, () => console.log(`API listening on :${port}`));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : "startup failed");
  process.exit(1);
});
