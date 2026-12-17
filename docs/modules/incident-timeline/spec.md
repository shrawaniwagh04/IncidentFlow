---
module: incident-timeline
doc: spec
status: draft
updated: 2026-12-17
---

# Incident Timeline — Spec

## Purpose
Keeps the append-only, chronological record of everything that happened in an incident (automatic system events plus responders' manual notes) and the separate, stakeholder-facing status updates. It also exports both as Markdown as the basis for a later postmortem.

## Problem / goal
After an incident the team must be able to reconstruct what happened without outside notes, and stakeholders need plain status without internal chatter. Goal: a trustworthy, uneditable log and a clean public-to-the-org update feed.

## Users / personas
- **Responder / IC** – writes notes, posts status updates, exports.
- **Admin** – same as Responder.
- **Stakeholder** – reads status updates only (see Q-4 resolution below).

## Scope
**In scope:** timeline entries (system, note, correction), consuming lifecycle and other modules' events, backdated notes, corrections by reference, status updates, event emission for status updates, Markdown export, read cursor for polling.
**Out of scope:** the incident record and its change history (`incident-lifecycle`), responder/IC assignment (`incident-roles`), the page layout and live refresh (`incident-visibility`), posting to Slack (`slack-integration`, consumes our event), postmortem workflow.

## Resolved decision: stakeholder visibility (lifecycle Q-4)
Stakeholders see **status updates only** (FR-26), never the internal timeline. Internal timeline and change reasons are visible to Admin and Responder. Rationale: FR-25 says updates are "shown separately from the internal timeline" and FR-26 grants Stakeholders updates specifically; internal notes may contain unvetted detail. Follow-up for `incident-lifecycle`: restrict `GET /incidents/{id}/changes` to Admin/Responder (see review D-1).

## Requirements
| ID | Requirement | Priority | Source |
|---|---|---|---|
| REQ-1 | The timeline is an append-only, chronological list of entries per incident. Entries can never be edited or deleted through the app or API. | Must | FR-21, FR-24, NFR-4 |
| REQ-2 | System entries are created automatically from events: declaration, severity change, status change, resolve, reopen, edit (lifecycle); role changes (`incident-roles`); action-item create/complete/change (`action-item`); integration events incl. "sync failed" (integration modules). | Must | FR-22, FR-32, FR-40 |
| REQ-3 | Event consumption is idempotent (the same event id never creates two entries) and preserves per-incident order; a bad or unknown event never blocks later events. | Must | NFR-9 |
| REQ-4 | Responders and Admins can add manual notes: free text (1–4000 chars) with an optional `occurredAt` (backdating) that is not in the future and not before the incident's declaration time. Both `occurredAt` and the real `recordedAt` are stored. | Must | FR-23 |
| REQ-5 | A correction is a new entry that references the earlier entry (`corrects`); the original stays visible and is shown as "corrected by …". Any entry can be corrected. | Must | FR-24 |
| REQ-6 | Responders and Admins can post a status update: message (1–2000 chars) plus a snapshot of the incident's current status at posting time. Posting an update does not change the incident status. Updates are stored separately from timeline entries; each posting also adds a system timeline entry. | Must | FR-25 |
| REQ-7 | Status updates are readable by every authenticated user including Stakeholders; the internal timeline is readable by Admin and Responder only. | Must | FR-26, FR-19 |
| REQ-8 | Posting a status update publishes `incident.status_update_posted` after commit; consumers (Slack) run asynchronously and their failure never fails or rolls back the post. | Must | FR-35, FR-40, NFR-9 |
| REQ-9 | Admin/Responder can export an incident's timeline and status updates as one Markdown file with incident header, entries in chronological order (UTC), corrections shown, and user text escaped. | Must | FR-27 |
| REQ-10 | Role checks are enforced server-side on every call; Stakeholders get 403 on timeline reads and all writes. | Must | NFR-5, FR-2 |
| REQ-11 | Every manual entry and update is attributed to the acting user; system entries record the event's actor. Timestamps stored in UTC and returned as ISO-8601 UTC. | Must | FR-4, NFR-10 |
| REQ-12 | Entries are ordered by `occurredAt`, ties broken by insertion sequence, so a backdated note appears in its true place and ordering is stable. | Must | FR-21, FR-23 |
| REQ-13 | Note and status-update writes complete in ≤ 500 ms p95 (no integration calls in the request path). | Should | NFR-2 |
| REQ-14 | Timeline and updates can be fetched incrementally (`since` cursor) so a client can poll within the ≤ 15 s refresh target. | Should | FR-20 (supports) |
| REQ-15 | Writes to an archived incident are rejected; notes and updates on a Resolved incident are allowed. | Should | NFR-12 (design-derived) |

## Scenarios and acceptance criteria
**S1 Auto entry (REQ-2, 3)** Given the IC changes status, when `incident.status_changed` is delivered (even twice), then exactly one entry "Status Investigating → Mitigating by <IC>" appears.
**S2 Manual note (REQ-4, 12)** Given a Responder adds "restarted pod" with `occurredAt` 10 min ago, then it appears 10 min back in order and shows "recorded 10 min later".
**S3 Bad backdate (REQ-4)** Given `occurredAt` in the future or before declaration, then 422 and nothing stored.
**S4 Correction (REQ-5)** Given a wrong note, when a Responder posts a correction, then the old note remains, marked corrected, linking to the new one.
**S5 Delete attempt (REQ-1)** Given any entry, then no edit or delete route exists and the DB rejects update/delete.
**S6 Status update (REQ-6, 7, 8)** Given incident is Mitigating, when a Responder posts "Fix rolling out", then the update stores status Mitigating, a Stakeholder can read it, and `incident.status_update_posted` is queued.
**S7 Stakeholder (REQ-7, 10)** Given a Stakeholder, when they request the timeline, then 403; the updates list returns 200.
**S8 Slack down (REQ-8)** Given Slack is unavailable, then posting still returns 201.
**S9 Export (REQ-9)** Given an incident with notes, corrections and updates, then the exported Markdown lists them chronologically with UTC times and escaped text.

## Non-functional requirements
- **Performance:** REQ-13; timeline list p95 ≤ 2 s page load for incidents up to 2 000 entries (paginated, 200 per page).
- **Security:** authz on every route; user text is length-limited, stored raw and escaped on render and export (XSS, Markdown/HTML injection); no secrets in logs.
- **Accessibility:** timeline is a semantic list with time elements; corrections and system vs manual entries are distinguishable without colour; WCAG 2.1 AA.
- **Audit:** REQ-1 plus DB-level immutability; the timeline is itself the audit trail for narrative events.
- **Observability:** structured logs per write and per consumed event; consumer lag metric.

## Dependencies
- `incident-lifecycle` – events (outbox) and incident header data (`public_id`, title, severity, status, services, `declared_at`, `archived_at`).
- `access-control` – identity and global role.
- Event producers: `incident-roles`, `action-item`, `slack-integration`, `jira-integration`, `integration-resilience` (agree event schema `{eventId, type, incidentId, actorId?, at, payload}`).
- Consumer of our events: `slack-integration`.

## Assumptions / Open questions
- A-1: Any Responder or Admin may write to any incident (not only listed responders); `incident-roles` may tighten later.
- A-2: Backdating floor is the incident's `declared_at`.
- A-3: A status update's "current status" is a snapshot, not a status change.
- A-4: Corrections can target any entry, including system entries.
- A-5: Event types not yet defined by other modules are rendered generically ("<type> by <actor>") until mapped.
- Q-1: Should note text support Markdown, or plain text only? (Assumed plain text, escaped.)
- Q-2: Should status updates be editable/retractable? (Assumed no; post a follow-up update.)
- Q-3: Do Stakeholders need Markdown export of updates? (Assumed no.)
- Q-4: Is a minimum update cadence/reminder wanted? (Assumed out of scope; needs severity SLAs, discovery Q3.)
