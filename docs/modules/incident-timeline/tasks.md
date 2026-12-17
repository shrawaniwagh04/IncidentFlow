---
module: incident-timeline
doc: tasks
status: draft
updated: 2026-12-17
---

# Incident Timeline — Tasks

Format: `T-n title (REQs) [size] [depends]`. Paths indicative until the stack is fixed (`incident-lifecycle` T-1).

## P1 Store and consumer
- [ ] T-1 Migration: `timeline_entry` with constraints, indexes, seq (REQ-1, REQ-11, REQ-12) [M]
- [ ] T-2 DB privileges and trigger blocking UPDATE/DELETE on `timeline_entry` (REQ-1) [S] [depends: T-1]
- [ ] T-3 Define shared event contract `{eventId,type,incidentId,actorId?,at,payload}` and contract tests (REQ-2, REQ-3) [S]
- [ ] T-4 Event consumer: dedupe on `source_event_id`, generic template, dead-letter log (REQ-3) [M] [depends: T-1, T-3]
- [ ] T-5 Templates for lifecycle events: declared, severity, status, resolved, reopened, edited, archived, unarchived (REQ-2) [M] [depends: T-4]
- [ ] T-6 Hook consumer into outbox worker; replay/backfill test (REQ-3) [S] [depends: T-5]

## P2 Manual notes and corrections
- [ ] T-7 Service: add note with validation and backdating rule (declared_at ≤ t ≤ now+skew) (REQ-4) [M] [depends: T-1]
- [ ] T-8 Service: correction entry referencing same-incident target (REQ-5) [S] [depends: T-7]
- [ ] T-9 Archived-incident write guard (REQ-15) [S] [depends: T-7]
- [ ] T-10 API: `GET timeline` with `since`, `limit`, cursor, order (REQ-12, REQ-14) [M] [depends: T-1]
- [ ] T-11 API: `POST notes`, `POST corrections`; authz guard integration (REQ-4, REQ-5, REQ-10) [S] [depends: T-8, T-9]
- [ ] T-12 UI: timeline list (system vs note vs correction, "corrected by", recorded-later hint) (REQ-1, REQ-5, REQ-12) [M] [depends: T-10]
- [ ] T-13 UI: add-note form with optional backdate picker and errors (REQ-4) [M] [depends: T-11]

## P3 Status updates
- [ ] T-14 Migration: `status_update` (append-only) (REQ-6, REQ-1) [S] [depends: T-1]
- [ ] T-15 Service: post update (snapshot status, system entry, outbox row in one transaction) (REQ-6, REQ-8) [M] [depends: T-14, T-9]
- [ ] T-16 API: `POST/GET updates` with role rules; Stakeholder 403 on timeline (REQ-6, REQ-7, REQ-10) [M] [depends: T-15]
- [ ] T-17 Publish `incident.status_update_posted` schema for `slack-integration` (REQ-8) [S] [depends: T-15]
- [ ] T-18 UI: updates feed (all roles) and post-update form with current status shown (REQ-6, REQ-7) [M] [depends: T-16]

## P4 Export
- [ ] T-19 Markdown exporter: header, updates, timeline, corrections, escaping (REQ-9) [M] [depends: T-10, T-14]
- [ ] T-20 API `GET export.md` with download headers and role guard (REQ-9, REQ-10) [S] [depends: T-19]
- [ ] T-21 UI: export button for Responder/Admin (REQ-9) [S] [depends: T-20]

## P5 Hardening
- [ ] T-22 Permission-matrix test suite for all routes × roles (REQ-7, REQ-10) [M] [depends: T-20]
- [ ] T-23 Load test: writes p95 ≤ 500 ms; 2 000-entry timeline read (REQ-13) [M] [depends: T-20]
- [ ] T-24 Accessibility pass: semantic list, `time` elements, non-colour cues, keyboard, 375 px (REQ-1, REQ-5) [M] [depends: T-18, T-13]
- [ ] T-25 Metrics/alerts: consumer lag, dead letters, duplicates, write latency (REQ-3, REQ-13) [S] [depends: T-6]
- [ ] T-26 Polling client helper using `since=<seq>` (≤ 15 s) for `incident-visibility` (REQ-14) [S] [depends: T-10]
- [ ] T-27 Module README and API/event reference (all) [S] [depends: T-20]
