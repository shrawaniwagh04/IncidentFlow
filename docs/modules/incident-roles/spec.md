---
module: incident-roles
doc: spec
status: draft
updated: 2026-12-17
---

# Incident Roles — Spec

## Purpose
Owns who is working an incident: the single Incident Commander (IC), IC handoff, and the responder list with optional role labels (Comms, Ops, Scribe…). It also provides the at-a-glance people summary shown on the incident page.

## Problem / goal
People join, leave and hand over during long incidents. Everyone must always know who is in charge and who is doing what, and every change must be recorded for the timeline.

## Users / personas
- **IC** – hands off command, adds/removes responders, sets labels.
- **Admin** – same powers on any incident; recovers incidents whose IC is inactive.
- **Responder** – sees the team; is added/removed by IC/Admin.
- **Stakeholder** – read-only view of who is IC.

## Scope
**In scope:** IC reassignment (handoff), responder add/remove, role labels, people summary, handling of an inactive IC, audit and events.

**Out of scope:** the initial IC at declaration and `incident.commander_id` schema (`incident-lifecycle`), user invitation/deactivation and global roles (`access-control`), rendering timeline entries (`incident-timeline`), Slack channel invites (`slack-integration` consumes our events), on-call/paging.

## Requirements
| ID | Requirement | Priority | Source |
|---|---|---|---|
| REQ-1 | Every incident has exactly one IC at all times; the initial IC is the user the declarer picked at declaration, who differs from the declarer (set by `incident-lifecycle`). No operation may leave an incident with zero or two ICs. | Must | FR-13 |
| REQ-2 | The current IC or an Admin can hand off command to another active user whose global role is Responder or Admin. Handoff takes effect immediately (no acceptance step). Handing off to the current IC is rejected. | Must | FR-14, FR-2 |
| REQ-3 | Each handoff records actor, UTC time, previous IC, new IC and an optional note, and is published as a timeline event. | Must | FR-14, FR-22 |
| REQ-4 | IC or Admin can add an active Responder/Admin user to an incident's responder list, with an optional role label (≤ 40 chars, free text; Comms/Ops/Scribe suggested). A user appears at most once. | Must | FR-15 |
| REQ-5 | IC or Admin can remove a responder. Removal keeps history (soft remove) and can be re-added. The current IC cannot be removed from the incident other than by handing off first. | Must | FR-15 |
| REQ-6 | IC or Admin can set, change or clear a responder's role label. | Should | FR-15 |
| REQ-7 | The incident page can fetch current IC plus responders (with labels) in one call; the IC is always shown first and is not duplicated in the responder list. | Must | FR-16 |
| REQ-8 | If the IC's user account is deactivated, the people summary marks the IC as inactive and an Admin can reassign command. Automatic reassignment does not happen. | Must | FR-14, resolves lifecycle Q-5 |
| REQ-9 | `isCommander(incidentId, userId)` from `incident-lifecycle` remains the single authority for IC checks and returns the new IC immediately after a handoff. | Must | FR-13 |
| REQ-10 | Authorization is server-side on every call: IC/Admin write, all authenticated users read; Stakeholders never write. | Must | NFR-5, FR-2 |
| REQ-11 | All changes are attributed to the acting user and written to an append-only role-change log. | Must | FR-4, NFR-4 |
| REQ-12 | Each change publishes a domain event after commit via the outbox; consumer failure never fails the change. | Must | FR-22, FR-40, NFR-9 |
| REQ-13 | Concurrent handoffs/changes are safe: a handoff carries the expected current IC and is rejected with conflict if it no longer matches. | Should | design-derived |
| REQ-14 | Role changes are rejected on archived incidents; they are allowed on Resolved ones (follow-up work). | Should | NFR-12 |
| REQ-15 | Handoff and responder writes complete in ≤ 500 ms p95 with no integration call in the request path. | Should | NFR-2 |

## Scenarios and acceptance criteria
**S1 Handoff (REQ-2, 3, 9):** Given I am IC of INC-7, when I hand off to an active Responder with note "shift end", then they are IC at once, `isCommander` is true for them and false for me, and a record with both names, time and note exists.
**S2 Invalid target (REQ-2):** Given the target is a Stakeholder or a deactivated user, then 422 and IC is unchanged.
**S3 Add responder (REQ-4, 6):** Given I am IC, when I add Dana with label "Comms", then she appears in the list; adding her again returns a conflict.
**S4 Remove (REQ-5):** Removing a normal responder succeeds; removing the IC via the responder endpoint is rejected with "hand off first".
**S5 Inactive IC (REQ-8):** Given the IC is deactivated, then the summary shows "IC inactive", the Admin hands off to a new IC, and non-admins cannot.
**S6 Race (REQ-13):** Two Admins hand off at once with the same expected IC; one succeeds, the other gets 409 with the new IC.
**S7 Notification outage (REQ-12):** Slack/timeline consumer down; handoff still succeeds and events retry later.

## Non-functional requirements
- **Performance:** REQ-15; people summary is one indexed read.
- **Security:** authz on every route; label text escaped on output and length-limited.
- **Accessibility/UX:** WCAG 2.1 AA; IC identified by text badge, not colour alone; usable at 375 px.
- **Audit:** REQ-11, entries immutable.
- **Observability:** structured log per write with incident ID, actor, action.

## UI / UX notes (from review.md)
- People panel: IC card first with "Incident Commander" badge, then responders with label chips; empty-label responders show no chip.
- "Hand off command" is a dialog naming from → to with optional note and a clear confirm; only IC/Admin see it enabled, others see it disabled with an explanation.
- Add responder: searchable list of active eligible users; label combobox with Comms/Ops/Scribe suggestions plus free text.
- Inactive IC: persistent warning banner; Admin sees "Reassign now".
- States: loading, empty (no responders besides IC), error, saving, conflict ("IC changed to X, review and retry").

## Dependencies
- `incident-lifecycle`: incident table with `commander_id`, `isCommander()`, outbox/event mechanism, authz guard, `incident.archived_at`.
- `access-control`: user directory (id, name, global role, active) and deactivation state.
- Consumers: `incident-timeline` (FR-22), `slack-integration` (invite IC/responders, FR-33), `incident-visibility` (people summary, FR-16).

## Assumptions / Open questions
- A-1: Only IC and Admin manage the responder list; responders cannot add themselves or others.
- A-2: Previous IC stays on the incident as a responder (no label) after handoff.
- A-3: One label per responder; a user can hold only one label at a time.
- A-4: Handoff is immediate, not subject to acceptance.
- A-5: Declaring user is already IC; they are not duplicated in the responder list.
- Q-1: Should a responder be allowed to leave an incident themselves? (Assumed no.)
- Q-2: Should an inactive IC trigger automatic reassignment (e.g. to the longest-serving responder) or an alert to Admins? (Assumed manual, banner only.)
- Q-3: Is a handoff acceptance step wanted for safety? (Assumed no, speed matters.)
- Q-4: Can Stakeholder-role users ever be added as observers? (Assumed no; they read all incidents anyway.)
