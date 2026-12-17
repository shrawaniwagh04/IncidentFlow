---
module: access-control
state: in-progress
session_started: 2026-12-17 17:00
updated: 2026-12-17 17:35
depends_on: []
---
## Progress
Done with passing tests: T-1, T-4..T-8, T-10..T-21, T-24, T-25, T-28, T-29.
Not done: T-2, T-3 (need PostgreSQL to run the migration/fixture), T-9 (OIDC adapter written, never run against a real IdP), T-22 (timeouts done, metrics not), T-23 (CSRF, headers, IP rate limit done; per-email limit not), T-26 (perf test needs DB), T-27 (a11y pass is manual).
## Files touched
- backend/src/modules/access-control/*, backend/migrations/20261217100000_access_control_create_tables.ts, backend/test/access-control/*
- frontend/src/modules/access-control/*, frontend/src/App.tsx, App.test.tsx
- docs/modules/access-control/{interface.md,design.md (Deviations),tasks.md}
## Shared-file edits
- backend/src/app.ts (createApp takes deps, guards /health, wires module), backend/src/server.ts (config, knex, seed), backend/package.json (+openid-client), .env.example (append), frontend/src/App.tsx (shell/routes)
## Blockers
- No PostgreSQL here (user chose to skip). 5 Knex tests (TC-16 real concurrency, TC-27, migration) are written but skipped without `TEST_DATABASE_URL`. TC-36 perf, TC-35 a11y, TC-33 staging drill not run.
- Email provider for invites still open (CONTEXT §6).
