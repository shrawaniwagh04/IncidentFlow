---
module: incident-lifecycle
doc: spec
status: built
updated: 2026-12-17
---

# Incident Lifecycle — Spec

## Purpose
Lets a Responder or Admin declare an incident and move it through its lifecycle (severity, status, affected services, resolution), with every change attributed and audited. It is the core record every other module (timeline, roles, visibility, action items, integrations) attaches to.

## Problem / goal
During an outage people need one authoritative record of "what is broken, how bad, and where are we". Goal: declare in ≤ 30 s on one screen, change severity/status quickly, and never lose who changed what and when.

## Users / personas
- **Responder** – declares incidents; read access otherwise (unless they are the IC).
- **Incident Commander (IC)** – per-incident; changes severity/status, resolves, edits.
- **Admin** – declares, changes anything, manages severity descriptions and the service catalog.
- **Stakeholder** – read-only.

## Scope
**In scope:** declare, unique ID, severity definitions, service catalog (admin CRUD), affected services, status transitions incl. reopen, resolve with summary, edit incident fields, audit of all changes, archive, domain events for other modules.

**Out of scope (owned elsewhere):** IC reassignment and responder list (`incident-roles`), timeline rendering and manual notes (`incident-timeline`), dashboard/list/search/live updates (`incident-visibility`), SSO and user admin (`access-control`), Slack/Jira calls (integration modules), postmortems.

## Requirements
| ID | Requirement | Priority | Source |
|---|---|---|---|
| REQ-1 | A Responder or Admin can declare an incident with title, description, severity and ≥1 affected service. Stakeholders cannot. The declarer must pick an initial IC who is a different user from themselves (decided 2026-12-17; differs from FR-13 "declarer is IC by default"). | Must | FR-5, FR-13 (initial only), NFR-8 |
| REQ-2 | Every incident gets a unique, immutable, human-readable ID `INC-<n>` (n sequential, never reused). | Must | FR-9 |
| REQ-3 | Severities are SEV1–SEV4; Admin can edit each severity's description (not its key). | Must | FR-6 |
| REQ-4 | Admin can create, rename, deactivate and reactivate services in the service catalog. Deactivated services stay on historical incidents but cannot be newly selected. | Must | FR-10, A3 |
| REQ-5 | An incident's affected services are chosen only from active catalog services and can be changed after declaration (see REQ-9). | Must | FR-10 |
| REQ-6 | Status is one of Investigating → Identified → Mitigating → Monitoring → Resolved. Any transition between active statuses (forward or backward) is allowed; Resolved → any active status is "reopen". New incidents start as Investigating. | Must | FR-7 |
| REQ-7 | Only the incident's IC or an Admin can change severity or status. Each change stores actor, UTC time, old value, new value and an optional reason. | Must | FR-8 |
| REQ-8 | Moving to Resolved requires a non-empty resolution summary (≤ 2000 chars). Reopening keeps the previous summary in history. | Must | FR-11 |
| REQ-9 | IC or Admin can edit title, description and affected services; each edit records actor, time and before/after values. | Must | FR-12 |
| REQ-10 | Every write is attributed to the authenticated user and written to an append-only audit log that cannot be updated or deleted through the app. | Must | FR-4, NFR-4 |
| REQ-11 | All permissions are enforced server-side on every API call; Stakeholders get 403 on any write. | Must | NFR-5, FR-2 |
| REQ-12 | Incidents are never hard-deleted; Admin can archive (hide from default views) and unarchive. | Must | NFR-12 |
| REQ-13 | Each lifecycle change publishes a domain event after commit; consumers (timeline, Slack, Jira) run asynchronously and their failure never fails or rolls back the change. | Must | FR-22, FR-40, NFR-9 |
| REQ-14 | Timestamps are stored in UTC and returned in ISO-8601 UTC. | Should | NFR-10 |
| REQ-15 | Declare and change-status/severity writes complete in ≤ 500 ms p95 (no integration calls in the request path). | Should | NFR-2 |
| REQ-16 | Concurrent edits are detected: a write based on a stale version is rejected with a conflict, not silently overwritten. | Should | (design-derived from FR-8/FR-12) |

## Scenarios and acceptance criteria
**S1 Declare (REQ-1, 2, 5)**
- Given a signed-in Responder, when they submit title, description, SEV2 and service "Payments", and a different active user as IC, then INC-n is created with status Investigating, that user is IC, and the response contains the ID. If they pick themselves as IC, the request is rejected with a validation error.
- Given no service selected, when they submit, then the request is rejected with a field error and nothing is created.

**S2 Change status (REQ-6, 7)**
- Given I am the IC, when I move Investigating → Mitigating with reason "failover started", then status changes and the change record shows me, the time and the reason.
- Given I am a Responder who is not IC, when I change status, then I get 403 and nothing changes.

**S3 Resolve and reopen (REQ-6, 8)**
- Given status Monitoring, when the IC resolves with no summary, then rejected.
- Given a Resolved incident, when the IC reopens to Investigating, then status changes, the prior summary remains in history.

**S4 Edit (REQ-9, 16)**
- Given two admins editing the same incident, when the second saves with a stale version, then they get a conflict response showing the current values.

**S5 Catalog (REQ-4, 5)**
- Given an Admin deactivates "Legacy API", then it cannot be selected for new edits, yet still shows on old incidents.

**S6 Integration failure (REQ-13)**
- Given the event consumer is down, when the IC changes severity, then the change succeeds and the event is retried later.

## Non-functional requirements
- **Performance:** see REQ-15. Catalog and severity lookups are cacheable.
- **Security:** authz on every endpoint; input validated and length-limited; output escaped (OWASP).
- **Accessibility:** declare form and status/severity controls meet WCAG 2.1 AA (labels, keyboard, non-colour severity cues); responsive on mobile.
- **Audit:** REQ-10; audit entries carry actor, UTC time, action, before/after.
- **Observability:** structured logs for each lifecycle write with incident ID and actor (no secrets).

## UI / UX notes (from review.md)
- Declare form: required title, severity (no default; each option shows its description), ≥1 service; description short and not heavily validated; one screen, inline errors.
- Severity/status never conveyed by colour alone (text + icon + colour).
- Non-IC/non-Admin users see controls disabled with "Only the IC or an Admin can change this"; the IC is named.
- Resolve opens a dialog requiring the summary; other status moves apply immediately with optional reason.
- Stale write shows who changed it and current values; user can re-apply.
- States to cover: loading, saving, error, empty (catalog), disabled, duplicate-name.
- Local time displayed with UTC on hover; usable at 375 px with ≥ 44 px touch targets; keyboard and screen-reader operable (focus trap in dialogs, live-region announcements).

## Dependencies
- `access-control` – authenticated user identity and global role (Admin/Responder/Stakeholder).
- `incident-roles` – later owns IC reassignment. After declaration, `incident-roles` is the only writer of `commander_id`; this module keeps the column and `isCommander()` unchanged. Until it exists, this module stores `commander_id` and exposes `isCommander(incidentId, userId)`.
- `incident-timeline` – consumes lifecycle events (this module does not render the timeline).

## Assumptions / Open questions
- A-1: Incident ID counter is global, not per-year or per-service.
- A-2: "Affected services" requires at least one (FR-5 says "service(s)"). **Confirmed 2026-12-17.**
- A-3: Reopen lets the IC pick any active target status; default Investigating.
- A-4: Admin also has IC powers on every incident.
- A-5: Archive is allowed only for Resolved incidents.
- Q-1: Must the declarer pick an IC other than themselves at declare time? **Resolved 2026-12-17: yes.**
- Q-2: Severity SLA/time-to-acknowledge are out of scope until Q3 in discovery is answered. **Resolved 2026-12-17: no SLAs in v1.**
- Q-3: Should severity descriptions changes apply retroactively to old incidents' display? (Assumed yes, descriptions are live lookups; key is what is stored.) **Confirmed 2026-12-17.**
- Q-4: May Stakeholders see change history and reasons, or only status updates (FR-26)? (Assumed all authenticated users can read.) **Resolved by `incident-timeline`: Stakeholders see status updates only; change history is Admin/Responder only.**
- Q-5: What happens when the IC is deactivated mid-incident? (Admin can act; reassignment belongs to `incident-roles`.) **Resolved by `incident-roles` REQ-8: inactive IC is flagged, Admin reassigns manually.**
- Q-6: Should archiving be blocked while action items are open? (Assumed no.) **Resolved by `action-item`: archiving never blocks on open items.**
- Q-7: Do non-IC responders need a "request change" path? (Assumed no; out of scope.) **Confirmed 2026-12-17: no.**
