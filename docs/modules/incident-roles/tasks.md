---
module: incident-roles
doc: tasks
status: draft
updated: 2026-12-17
---

# Incident Roles — Tasks

Format: `T-n title (REQs) [size] [depends]`. `lifecycle:T-x` refers to `incident-lifecycle/tasks.md`. Paths indicative until stack is chosen.

## P1 Data and read
- [ ] T-1 Migration: `incident_responder` with unique partial index (REQ-4, 5) [S] [depends: lifecycle:T-9]
- [ ] T-2 Migration: `role_change` append-only with privileges/trigger (REQ-11) [S] [depends: lifecycle:T-9]
- [ ] T-3 User-directory client interface + dev stub (eligibility, active flag) (REQ-2, 4, 8) [S]
- [ ] T-4 `GET /people` and `/people/changes` (IC first, active flags, no IC duplicate) (REQ-7, 8, 11) [M] [depends: T-1, T-2, T-3]

## P2 Responders
- [ ] T-5 Service: add responder with eligibility, uniqueness, archived check, role_change row (REQ-4, 11, 14) [M] [depends: T-4]
- [ ] T-6 Service: remove responder (soft), IC guard (REQ-5, 11) [S] [depends: T-5]
- [ ] T-7 Service: set/clear label, ≤ 40 chars (REQ-6, 11) [S] [depends: T-5]
- [ ] T-8 API routes + guard wiring for add/remove/label (REQ-4, 5, 6, 10) [M] [depends: T-5, T-6, T-7, lifecycle:T-3]
- [ ] T-9 UI: people panel (IC card, responder list, label chips, empty state) (REQ-7) [M] [depends: T-4]
- [ ] T-10 UI: add-responder picker with label suggestions, remove, edit label (REQ-4, 5, 6) [M] [depends: T-8, T-9]

## P3 Handoff
- [ ] T-11 Service: `changeCommander` with row lock, expected-IC compare-and-set, eligibility, previous-IC-as-responder (REQ-1, 2, 3, 13) [L] [depends: T-5]
- [ ] T-12 Outbox events for all four role events, in same transaction (REQ-3, 12) [M] [depends: T-11, lifecycle:T-20]
- [ ] T-13 API `PUT /commander` with 409 body containing current IC (REQ-2, 13) [S] [depends: T-11]
- [ ] T-14 Verify `isCommander` returns new IC immediately; add contract test (REQ-9) [S] [depends: T-11]
- [ ] T-15 UI: hand-off dialog (from → to, note, confirm), conflict message (REQ-2, 3, 13) [M] [depends: T-13, T-9]

## P4 Inactive IC and archive
- [ ] T-16 People read flags inactive IC; Admin-only reassign path verified (REQ-8) [S] [depends: T-4, T-13]
- [ ] T-17 UI: inactive-IC banner with "Reassign now" for Admin (REQ-8) [S] [depends: T-15, T-16]
- [ ] T-18 Reject all role writes on archived incidents (REQ-14) [S] [depends: T-8, T-13]

## P5 Hardening
- [ ] T-19 Permission-matrix tests, all routes × roles (REQ-10) [M] [depends: T-18]
- [ ] T-20 Concurrency tests: simultaneous handoffs, add-vs-handoff, rollback-on-failure (REQ-1, 13) [M] [depends: T-13]
- [ ] T-21 Sole-writer check for `commander_id` (static check/test) (REQ-1, 9) [S] [depends: T-14]
- [ ] T-22 Load test p95 ≤ 500 ms (REQ-15) [S] [depends: T-18]
- [ ] T-23 Accessibility pass: badge not colour-only, dialog focus trap, 375 px, live-region announce (REQ-7) [M] [depends: T-15, T-17]
- [ ] T-24 Metrics (handoff count, 409 rate, inactive-IC gauge) and logs (REQ-8, 11, 15) [S] [depends: T-12]
- [ ] T-25 Event schema doc for timeline/Slack consumers and API reference (REQ-12) [S] [depends: T-12]
