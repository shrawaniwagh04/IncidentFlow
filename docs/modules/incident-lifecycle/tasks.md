---
module: incident-lifecycle
doc: tasks
status: draft
updated: 2026-12-17
---

# Incident Lifecycle — Tasks

Format: `T-n title (REQs) [size] [depends]`. Paths are indicative until the stack is chosen (T-1).

## P0 Foundations
- [ ] T-1 Confirm stack and create project skeleton, lint, CI (REQ-15) [M] — done when CI runs an empty test suite
- [ ] T-2 Set up DB migration tooling and a test database fixture (REQ-10) [S] [depends: T-1]
- [x] T-3 Add authz guard with role + IC check and a dev identity stub (REQ-11) [M] [depends: T-1]
- [x] T-4 Add error-body format, validation helper, structured logger (REQ-11, REQ-15) [S] [depends: T-1]

## P1 Reference data
- [x] T-5 Migration: `severity`, `service`, `catalog_audit`; seed SEV1–4 (REQ-3, REQ-4) [S] [depends: T-2]
- [x] T-6 API: `GET /severities`, `PUT /severities/{key}` with audit (REQ-3) [S] [depends: T-3, T-5]
- [x] T-7 API: services list/create/rename/deactivate, unique name (REQ-4) [M] [depends: T-3, T-5]
- [x] T-8 UI: admin pages for severity text and service catalog (REQ-3, REQ-4) [M] [depends: T-6, T-7]

## P2 Declare
- [x] T-9 Migration: `incident`, `incident_service`, `incident_change`, ID sequence, no-DELETE grant (REQ-2, REQ-10, REQ-12, REQ-14) [M] [depends: T-5]
- [x] T-10 Service: declare with validation, initial status, IC picked by declarer (≠ declarer, active user), ≥1 active service (REQ-1, REQ-2, REQ-5) [M] [depends: T-9]
- [x] T-11 API: `POST /incidents`, `GET /incidents/{id}` (REQ-1, REQ-11) [S] [depends: T-10]
- [x] T-12 UI: declare form, one screen, defaults (SEV, services), inline errors (REQ-1) [M] [depends: T-11]

## P3 Change & resolve
- [x] T-13 Service: severity change with reason + change record (REQ-7) [S] [depends: T-10]
- [x] T-14 Service: status change, resolve requires summary, reopen rule (REQ-6, REQ-8) [M] [depends: T-13]
- [x] T-15 Service: edit title/description/services with before/after audit (REQ-5, REQ-9) [M] [depends: T-10]
- [x] T-16 Optimistic locking + 409 response with current state (REQ-16) [S] [depends: T-13]
- [x] T-17 API: severity, status, patch, changes endpoints (REQ-7, REQ-9, REQ-11) [M] [depends: T-14, T-15, T-16]
- [x] T-18 UI: severity/status controls, resolve dialog with summary, reopen, edit form, conflict message (REQ-6–9, REQ-16) [L] [depends: T-17]

## P4 Audit, events, archive
- [x] T-19 DB trigger/privileges blocking update/delete on `incident_change` (REQ-10) [S] [depends: T-9]
- [x] T-20 Migration + write path for `outbox` in the same transaction as changes (REQ-13) [M] [depends: T-13, T-14, T-15]
- [x] T-21 Outbox worker with retry/backoff, ordering per incident, idempotency key (REQ-13) [M] [depends: T-20]
- [x] T-22 Archive/unarchive service + API (Admin, Resolved only) (REQ-12) [S] [depends: T-17]
- [x] T-23 Publish `isCommander` contract and event schema doc for timeline/Slack/Jira (REQ-13) [S] [depends: T-21]

## P5 Hardening
- [x] T-24 Permission-matrix test suite across all routes and roles (REQ-11) [M] [depends: T-22]
- [ ] T-25 Load test: declare and status change p95 ≤ 500 ms at 50 active incidents (REQ-15) [M] [depends: T-22]
- [x] T-26 UTC/ISO-8601 serialization check and timezone display in UI (REQ-14) [S] [depends: T-18]
- [ ] T-27 Accessibility pass (keyboard, labels, non-colour severity cue, mobile) (REQ-1, REQ-6) [M] [depends: T-18]
- [ ] T-28 Metrics and alerts: write latency, 409 rate, outbox backlog age (REQ-13, REQ-15) [S] [depends: T-21]
- [x] T-29 API reference doc and module README (all) [S] [depends: T-22]

## Build notes (2026-12-17)
- Not ticked: **T-1** (skeleton exists; no CI or lint set up), **T-2** (migration tooling exists, but the DB fixture ran only on PGlite, a single-connection stand-in, never on a real PostgreSQL), **T-25** (load test not run), **T-27** (a11y pass is manual; axe not installed), **T-28** (in-process metrics plus a backlog-age log alert only; no metrics backend or alert routing).
- DB-dependent ticks (T-9, T-19, T-20, T-21) were verified on PGlite (`TEST_DB_POOL_MAX=1`). Real-concurrency checks (TC-6, TC-22 under parallel connections, the two-connection SKIP LOCKED check in TC-32) still need a real PostgreSQL.
- T-3 uses access-control's `requireRole`/`getCurrentUser` and its `x-dev-user` identity stub (`DEV_IDENTITY_STUB=true`), as the user chose.
