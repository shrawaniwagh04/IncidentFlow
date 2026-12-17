---
module: action-item
doc: tasks
status: draft
updated: 2026-12-17
---

# Action Item — Tasks

Format: `T-n title (REQs) [size] [depends]`. Paths are indicative until the stack is chosen in `incident-lifecycle` T-1. "IL T-n" means a task in `incident-lifecycle`.

## P1 Data and create
- [ ] T-1 Migration: `action_item` with constraints, sequence for `AI-n`, no-DELETE grant (REQ-1, 3, 13, 15) [M] [depends: IL T-9]
- [ ] T-2 Service: create item with validation (active owner, due date, priority, incident exists in any state) (REQ-1, 4) [M] [depends: T-1]
- [ ] T-3 API: `POST /incidents/{id}/action-items`, `GET .../action-items?status=`, `GET /action-items/{id}` (REQ-1, 4, 5, 10) [M] [depends: T-2, IL T-3]
- [ ] T-4 UI: inline create form and per-incident list with status filter and empty state (REQ-1, 5) [M] [depends: T-3]

## P2 Edit and status
- [ ] T-5 Service: edit fields with before/after (REQ-2) [S] [depends: T-2]
- [ ] T-6 Service: status change, Won't do reason, `completed_at` set/clear, same-status 422 (REQ-3) [M] [depends: T-2]
- [ ] T-7 Optimistic locking and 409 with current item (REQ-14) [S] [depends: T-5]
- [ ] T-8 API: `PATCH`, `POST .../status` (REQ-2, 3, 10, 14) [S] [depends: T-5, T-6, T-7]
- [ ] T-9 UI: edit form, one-click Done, Won't do dialog with reason, conflict message (REQ-2, 3, 14) [M] [depends: T-8]

## P3 Cross-incident views
- [ ] T-10 Indexes `(owner_id,status,due_date)` and `(status,due_date)` (REQ-16) [S] [depends: T-1]
- [ ] T-11 Query + API: `GET /action-items` with owner, status, overdue, incident, sort, pagination (REQ-6, 7, 16) [M] [depends: T-10, T-3]
- [ ] T-12 UI: "My items" page with Active/Overdue tabs, badge, links to incident, empty states (REQ-6, 7) [M] [depends: T-11]
- [ ] T-13 UI: overdue text + icon, local date display, responsive layout (REQ-7, 15) [S] [depends: T-12]

## P4 Audit, events, Jira hook
- [ ] T-14 Migration: `action_item_change` with insert/select-only privileges and update/delete trigger (REQ-9) [S] [depends: T-1]
- [ ] T-15 Write change rows with actor (user or system) in create/edit/status (REQ-9) [M] [depends: T-14, T-6]
- [ ] T-16 Publish `action_item.*` events to the shared outbox in the same transaction; document schema (REQ-8) [M] [depends: T-15, IL T-20]
- [ ] T-17 API: `GET /action-items/{id}/changes` (REQ-9, 10) [S] [depends: T-15]
- [ ] T-18 Sync fields and `recordSyncResult` (sanitised error, change row, `sync_changed` event) (REQ-11) [M] [depends: T-16]
- [ ] T-19 `applyExternalStatus` and `getItemForSync`; freeze interface and review with jira-integration (REQ-11, 12) [M] [depends: T-18]
- [ ] T-20 UI: show Jira key/link and "sync failed" badge from `sync_state` (REQ-11) [S] [depends: T-18, T-4]

## P5 Hardening
- [ ] T-21 Permission-matrix test suite for all routes and roles (REQ-10) [M] [depends: T-8, T-17]
- [ ] T-22 Accessibility pass: keyboard, dialogs focus trap, live-region announcements, 375 px (REQ-1, 3, 7) [M] [depends: T-9, T-13]
- [ ] T-23 Load test: writes p95 ≤ 500 ms, lists p95 ≤ 2 s on 5 000 items / 200 users (REQ-16) [M] [depends: T-11]
- [ ] T-24 Metrics and logs: write/list latency, 409 rate, failed-sync count (REQ-16, 11) [S] [depends: T-16, T-18]
- [ ] T-25 API reference and module README (all) [S] [depends: T-19]
