---
module: incident-timeline
doc: tasks
status: draft
updated: 2026-12-17
---

# Incident Timeline — Tasks

Format: `T-n title (REQs) [size] [depends]`. Paths indicative until the stack is fixed (`incident-lifecycle` T-1).

## P1 Store and consumer
- [x] T-1 Migration: `timeline_entry` with constraints, indexes, seq (REQ-1, REQ-11, REQ-12) [M]
- [x] T-2 DB privileges and trigger blocking UPDATE/DELETE on `timeline_entry` (REQ-1) [S] [depends: T-1]
- [x] T-3 Define shared event contract `{eventId,type,incidentId,actorId?,at,payload}` and contract tests (REQ-2, REQ-3) [S]
- [x] T-4 Event consumer: dedupe on `source_event_id`, generic template, dead-letter log (REQ-3) [M] [depends: T-1, T-3]
- [x] T-5 Templates for lifecycle events: declared, severity, status, resolved, reopened, edited, archived, unarchived (REQ-2) [M] [depends: T-4]
- [x] T-6 Hook consumer into outbox worker; replay/backfill test (REQ-3) [S] [depends: T-5]

## P2 Manual notes and corrections
- [x] T-7 Service: add note with validation and backdating rule (declared_at ≤ t ≤ now+skew) (REQ-4) [M] [depends: T-1]
- [x] T-8 Service: correction entry referencing same-incident target (REQ-5) [S] [depends: T-7]
- [x] T-9 Archived-incident write guard (REQ-15) [S] [depends: T-7]
- [x] T-10 API: `GET timeline` with `since`, `limit`, cursor, order (REQ-12, REQ-14) [M] [depends: T-1]
- [x] T-11 API: `POST notes`, `POST corrections`; authz guard integration (REQ-4, REQ-5, REQ-10) [S] [depends: T-8, T-9]
- [x] T-12 UI: timeline list (system vs note vs correction, "corrected by", recorded-later hint) (REQ-1, REQ-5, REQ-12) [M] [depends: T-10]
- [x] T-13 UI: add-note form with optional backdate picker and errors (REQ-4) [M] [depends: T-11]

## P3 Status updates
- [x] T-14 Migration: `status_update` (append-only) (REQ-6, REQ-1) [S] [depends: T-1]
- [x] T-15 Service: post update (snapshot status, system entry, outbox row in one transaction) (REQ-6, REQ-8) [M] [depends: T-14, T-9]
- [x] T-16 API: `POST/GET updates` with role rules; Stakeholder 403 on timeline (REQ-6, REQ-7, REQ-10) [M] [depends: T-15]
- [x] T-17 Publish `incident.status_update_posted` schema for `slack-integration` (REQ-8) [S] [depends: T-15]
- [x] T-18 UI: updates feed (all roles) and post-update form with current status shown (REQ-6, REQ-7) [M] [depends: T-16]

## P4 Export
- [x] T-19 Markdown exporter: header, updates, timeline, corrections, escaping (REQ-9) [M] [depends: T-10, T-14]
- [x] T-20 API `GET export.md` with download headers and role guard (REQ-9, REQ-10) [S] [depends: T-19]
- [x] T-21 UI: export button for Responder/Admin (REQ-9) [S] [depends: T-20]

## P5 Hardening
- [x] T-22 Permission-matrix test suite for all routes × roles (REQ-7, REQ-10) [M] [depends: T-20]
- [ ] T-23 Load test: writes p95 ≤ 500 ms; 2 000-entry timeline read (REQ-13) [M] [depends: T-20]
- [ ] T-24 Accessibility pass: semantic list, `time` elements, non-colour cues, keyboard, 375 px (REQ-1, REQ-5) [M] [depends: T-18, T-13]
- [ ] T-25 Metrics/alerts: consumer lag, dead letters, duplicates, write latency (REQ-3, REQ-13) [S] [depends: T-6]
- [x] T-26 Polling client helper using `since=<seq>` (≤ 15 s) for `incident-visibility` (REQ-14) [S] [depends: T-10]
- [x] T-27 Module README and API/event reference (all) [S] [depends: T-20]

## Build notes (2026-12-17)
All tasks ticked have passing tests: backend 52 pass (47 in memory + 5 on PGlite with `TEST_DB_POOL_MAX=1`, a stand-in for PostgreSQL), frontend 11 pass, typecheck and build clean.
Not ticked:
- T-23: only in-process smoke tests (memory store): 50 incidents mixed writes p95 far below 500 ms, 2 000 entries in 10 pages, and the same 2 000-entry read on PGlite. A real load test against PostgreSQL has not run.
- T-24: structural a11y checks in unit tests only (semantic list, `time` elements, text labels, labelled form fields, 44 px targets). No axe run, no screen-reader or 375 px check; these are manual.
- T-25: counters exist (`metrics.ts`: consumer lag, dead letters, duplicates, write p95) and are tested, but there is no metrics backend or alert wiring yet.
- T-2: the append-only triggers are proven on PGlite, not on a real PostgreSQL server.
