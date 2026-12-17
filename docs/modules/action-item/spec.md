---
module: action-item
doc: spec
status: draft
updated: 2026-12-17
---

# Action Item — Spec

## Purpose
Tracks follow-up work arising from an incident: who owns it, when it is due, and whether it is done. Items stay trackable after the incident is resolved, are visible across incidents in "my items" and "overdue" views, and report their changes to the incident timeline.

## Problem / goal
Follow-ups get lost once the incident is over. Goal: 100% of action items have an owner and stay visible until Done or Won't do (discovery success criteria), and every change is reconstructable from the timeline.

## Users / personas
- **Responder / IC** – create and update items, work their own items.
- **Admin** – same as Responder, on any item.
- **Stakeholder** – read-only.

## Scope
**In scope:** create/edit items on an incident, statuses (incl. Won't do with reason), after-resolution tracking, per-incident list, cross-incident "my items" and overdue views, audit, events for the timeline, reserved integration fields (Jira key/link, sync state) and the internal interface Jira integration uses.

**Out of scope (owned elsewhere):** Jira API calls, push/sync logic and the "sync failed" retry UI (`jira-integration`, `integration-resilience`); timeline rendering (`incident-timeline`); incident record and archive (`incident-lifecycle`); user admin (`access-control`); notifications/reminders for due dates.

## Requirements
| ID | Requirement | Priority | Source |
|---|---|---|---|
| REQ-1 | A Responder or Admin can create an action item on an incident with title, description, owner (an active user), due date and priority. Owner is mandatory; Stakeholders cannot create. | Must | FR-28 |
| REQ-2 | A Responder or Admin can edit title, description, owner, due date and priority of an item; each edit records actor, time and before/after values. | Must | FR-28, FR-4 |
| REQ-3 | Status is Open, In progress, Done or Won't do. New items start Open. Any status may move to any other (including reopening Done/Won't do). Won't do requires a non-empty reason (≤ 1000 chars); other changes may carry an optional reason. | Must | FR-29 |
| REQ-4 | Items can be created and changed while the incident is active, Resolved or archived; an incident's state never blocks item updates. | Must | FR-30 |
| REQ-5 | Each incident shows its action items (all statuses), filterable by status. | Must | FR-30 |
| REQ-6 | "My action items": a cross-incident list of items I own, defaulting to Open and In progress, sortable by due date and priority, each linking to its incident. | Must | FR-31 |
| REQ-7 | "Overdue": a cross-incident list of items with due date earlier than today and status Open or In progress; also filterable by owner. | Must | FR-31 |
| REQ-8 | Creation, edits, status changes and completion publish domain events after commit, carrying the incident ID, so the timeline can log them. Event delivery failure never fails the write. | Must | FR-32, FR-22, FR-40, NFR-9 |
| REQ-9 | Every write is attributed to the acting user (or a named system actor for Jira sync) and recorded in an append-only change log that the app cannot update or delete. | Must | FR-4, NFR-4 |
| REQ-10 | All permissions are enforced server-side on every API call; Stakeholders receive 403 on writes. | Must | NFR-5, FR-2 |
| REQ-11 | Each item has reserved integration fields: `external_key`, `external_url`, `sync_state` (none, pending, synced, failed), `sync_error`. Only an internal interface used by `jira-integration` can write them; they are returned on reads. | Must | FR-37, FR-38, FR-40 |
| REQ-12 | The internal interface lets the integration set an item's status (actor = system "jira-sync") using the same rules and audit as REQ-3 and REQ-9. | Should | FR-38 |
| REQ-13 | Items are never hard-deleted; an item that should not be done is set to Won't do with a reason. | Should | NFR-12 |
| REQ-14 | Concurrent edits are detected: a write based on a stale version is rejected with a conflict, not silently overwritten. | Should | design-derived |
| REQ-15 | Timestamps are stored in UTC and returned as ISO-8601; due date is a calendar date. | Should | NFR-10 |
| REQ-16 | Item writes complete in ≤ 500 ms p95 and list views load in ≤ 2 s p95 with 200 users and 50 concurrent active incidents. | Should | NFR-2, NFR-3 |

## Scenarios and acceptance criteria
**S1 Create (REQ-1, 8)** – Given a Responder on INC-12, when they submit title, owner Priya, due 2026-12-24, priority High, then an item AI-n is created as Open, an `action_item.created` event is published, and it appears in the incident's list and in Priya's "my items".
- Given no owner is chosen, then the request is rejected with a field error and nothing is created.

**S2 Status (REQ-3, 8)** – Given an Open item, when a Responder sets Won't do without a reason, then it is rejected; with reason it succeeds and the reason is stored and shown. Setting Done publishes `action_item.completed`.

**S3 After resolution (REQ-4)** – Given INC-12 is Resolved (or archived), when a Responder adds or completes an item, then it succeeds.

**S4 Views (REQ-6, 7)** – Given Priya owns three items, one Done, one overdue, then "my items" shows the two active ones by default, the overdue list shows the overdue one, and the Done item appears when the status filter includes Done.

**S5 Conflict (REQ-14)** – Given two users edit the same item, when the second saves with a stale version, then they get a conflict showing the current values.

**S6 Jira hook (REQ-11, 12)** – Given jira-integration reports key OPS-81 and state synced, then the item shows the key and link; when it reports Done from Jira, the item becomes Done with actor "jira-sync".

**S7 Event outage (REQ-8)** – Given the timeline consumer is down, when an item is completed, then the change succeeds and the event is retried later.

## Non-functional requirements
- **Performance:** REQ-16; "my items"/overdue use indexed queries and pagination (default 25, max 100).
- **Security:** server-side authz; input length limits; output escaping (OWASP); no secrets stored on items.
- **Accessibility:** WCAG 2.1 AA; status and overdue state conveyed by text and icon, not colour alone; responsive at 375 px.
- **Audit:** REQ-9; entries carry actor, UTC time, action, before/after.
- **Observability:** structured log per write with item ID, incident ID and actor.

## UI / UX notes (from review.md)
- Creation is a short inline form on the incident page: title, owner (required), due date, priority; description optional and collapsed.
- Owner picker defaults to nobody (forces a choice) but suggests the IC and incident responders first.
- Overdue items show "Overdue by N days" text + icon; due dates show local date with weekday.
- Won't do opens a dialog requiring the reason; Done applies in one click.
- "My items" opens on active items; counts for Overdue shown as a tab badge; empty state says what to do next.
- Show Jira key/link and a "sync failed" badge (rendered from `sync_state`; retry action is owned by `jira-integration`).
- States: loading, saving, error, empty, conflict, disabled (Stakeholder sees read-only text, not hidden controls).

## Dependencies
- `incident-lifecycle` – incident exists (`incident.id`/`public_id`); item writes allowed regardless of incident status/archive.
- `access-control` – user identity, global role, active users for the owner picker.
- `incident-timeline` – consumes `action_item.*` events (this module does not render the timeline).
- `jira-integration` / `integration-resilience` – use the REQ-11/12 interface; no calls from this module to Jira.

## Assumptions / Open questions
- A-1: Every item belongs to exactly one incident; standalone items are out of scope.
- A-2: Priority is Low, Medium, High.
- A-3: Any Responder or Admin can edit or change status of any item (not only the owner).
- A-4: Overdue uses the server's UTC date; "today" is not user-timezone aware in v1.
- A-5: Reassigning owner is an edit (REQ-2) and appears in the timeline; the new owner is not notified (no notifications in v1).
- A-6: Per incident-lifecycle Q-6, archiving an incident is not blocked by open items, and its items remain in "my items"/overdue.
- Q-1: Should items on archived incidents appear in "my items"/overdue by default? (Assumed yes while not Done/Won't do.)
- Q-2: What happens to items owned by a deactivated user? (Assumed they stay, flagged "owner inactive", and show in the overdue list for Admin.)
- Q-3: Is a due date mandatory? (FR-28 lists it; assumed required.)
- Q-4: Should Stakeholders see action items? (Assumed yes, read-only, since FR-19 puts actions on the detail page.)
- Q-5: Which Jira statuses map to which item statuses is decided in `jira-integration` (FR-39).
