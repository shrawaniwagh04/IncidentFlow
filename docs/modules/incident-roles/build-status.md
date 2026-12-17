---
module: incident-roles
state: in-progress
session_started: 2026-12-17 19:30
updated: 2026-12-17 20:10
depends_on: [incident-lifecycle, access-control]
---
## Progress
Done with passing tests: T-1..T-19, T-21, T-25 (see tasks.md build notes).
Not done: T-20 (real concurrent-connection test on PostgreSQL; add-vs-handoff race), T-22 (load test), T-23 (manual a11y pass), T-24 (inactive-IC gauge; no metrics backend).
Tests: backend roles 35 (31 run on memory stores; 4 DB tests skipped without `TEST_DATABASE_URL`, and all 4 pass on PGlite with `TEST_DB_POOL_MAX=1`). Frontend roles 13. Typecheck clean for this module. Lifecycle and access-control suites still pass.
Reviews: code-quality and performance reviews run; fixes applied (debounced user lookup, `role_change (incident_id, seq)` index, named hook).
## Files touched
- backend/src/modules/incident-roles/*, backend/migrations/20261217120000_incident_roles_create_tables.ts, backend/test/incident-roles/*
- frontend/src/modules/incident-roles/*
- docs/modules/incident-roles/{interface.md, design.md (Deviations), tasks.md}
## Shared-file edits
- backend/src/app.ts (+`incidentRoles` dep, one register line), backend/src/server.ts (wires KnexRolesStore), frontend/src/modules/incident-lifecycle/IncidentPage.tsx (one import and one `<PeoplePanel/>` line), docs/CONTEXT.md
## Blockers
- Built with the user's OK while `access-control` and `incident-lifecycle` were not `done` (dev identity stub).
- No real PostgreSQL: TC-22 real concurrency, TC-31 load, TC-33 a11y, TC-29 staging drill not run. TC-32/34 are covered by component tests, not a browser E2E.
- `state` left `in-progress` until the user accepts the open items as follow-ups.
- Note: an earlier commit (d7ec6fa, made by another session) already contains this module's backend files from mid-build.
