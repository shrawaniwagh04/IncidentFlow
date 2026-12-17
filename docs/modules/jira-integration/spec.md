---
module: jira-integration
doc: spec
status: draft
updated: 2026-12-17
---

# Jira Integration — Spec

## Purpose
Connects Incident Flow to Jira Cloud so follow-up work can live where engineering already tracks it. An action item can be pushed to Jira as an issue, and the Jira issue's status flows back to the action item. Admins configure the connection, project and field mapping.

## Problem / goal
Action items need to be tracked in the team's Jira backlog without double entry, and an item closed in Jira must not stay "Open" in Incident Flow. Goal: one-click push, automatic status sync back, and no impact on core incident actions when Jira is down.

## Users / personas
- **Admin** – configures connection, project, field/status mapping.
- **Responder / IC** – pushes action items, sees the Jira key, link and sync state.
- **Stakeholder** – read-only; sees the key and link only.

## Scope
**In scope:** Jira Cloud connection config, secret handling, project/issue-type selection, field and status mapping, push action item → issue, store key/link, status sync back (polling), sync-state exposure to the action-item UI.
**Out of scope:** retry policy, "sync failed" UI pattern and manual-retry mechanics (owned by `integration-resilience`, FR-40); action item data model and statuses (`action-item`); Jira Server/Data Center; syncing comments, attachments or edits back and forth; creating Jira projects; Slack; timeline rendering.

## Requirements
| ID | Requirement | Priority | Source |
|---|---|---|---|
| REQ-1 | Admin can configure the Jira Cloud connection (site URL, account email, API token). The token is write-only: stored encrypted/in the secret store, never returned by any API or shown in the UI (only "set / not set"). | Must | FR-39, NFR-6 |
| REQ-2 | Admin can test the connection and gets a clear pass/fail with a reason (bad URL, 401, 403, timeout) without the token being echoed. | Should | FR-39 |
| REQ-3 | Admin selects the target Jira project and issue type from lists fetched from Jira. | Must | FR-39 |
| REQ-4 | Admin edits the field mapping: priority → Jira priority, and the app-to-Jira field map (title→summary, description→description, due date→due date, owner→assignee, optional labels). Defaults are provided. | Must | FR-39 |
| REQ-5 | Admin edits the status mapping (Jira status/resolution → Open, In progress, Done, Won't do). Unmapped Jira statuses fall back to Jira's status category (To Do/In Progress/Done). | Must | FR-38, FR-39 |
| REQ-6 | A Responder, IC or Admin can push an action item to Jira. The request returns immediately and the push runs asynchronously. | Must | FR-37, NFR-9 |
| REQ-7 | A successful push creates one issue in the configured project using the mapping, includes a link back to the incident (INC-n) and action item, and stores issue key and URL on the action item. | Must | FR-37 |
| REQ-8 | An action item has at most one Jira issue. Pushing again after success is rejected; a retried push never creates a duplicate issue. | Must | FR-37 |
| REQ-9 | Jira status changes sync back to the action item within 5 minutes (p95) by polling linked, non-terminal issues. | Must | FR-38 |
| REQ-10 | A synced status is applied through the action-item interface so it is attributed to "Jira sync", audited and appears in the incident timeline. | Must | FR-38, FR-4, FR-32 |
| REQ-11 | A Jira "Won't do"-type resolution maps to Won't do with the reason "Closed in Jira: <resolution>" so the required reason rule holds. | Must | FR-29 via FR-38 |
| REQ-12 | If the owner has no matching Jira user (by email) the issue is created unassigned and the reason is recorded; the push does not fail. | Should | FR-37 |
| REQ-13 | All Jira calls are asynchronous, time-boxed (10 s) and never block core incident actions. Failure outcome is reported to `integration-resilience` (retry, "sync failed", timeline), not handled here. | Must | NFR-9, FR-40 |
| REQ-14 | Config endpoints are Admin-only; push is Responder/IC/Admin; Stakeholders get 403 on every write; enforced server-side. | Must | NFR-5 |
| REQ-15 | Changes to Jira configuration and mapping are audited with actor and time (secret values never logged; token change logged as "rotated"). | Must | NFR-4, NFR-6 |
| REQ-16 | When Jira is not configured or disabled, push controls show a disabled state with an explanation; existing links keep displaying. | Should | UX |
| REQ-17 | Jira rate limits (HTTP 429, Retry-After) are respected; polling is batched (one query for many issues). | Should | NFR-9 |
| REQ-18 | Structured logs and metrics for push and sync (counts, latency, last successful poll time) with no secrets in logs. | Should | NFR-11, NFR-6 |

## Scenarios and acceptance criteria
**S1 Configure (REQ-1, 3, 4, 15)**
- Given I am an Admin, when I save site URL, email and token, then a later GET shows "token: set" and never the token; an audit entry records me.
**S2 Push (REQ-6, 7, 8)**
- Given an action item without a Jira issue, when a Responder clicks "Push to Jira", then the UI immediately shows "Pushing…", and shortly after shows PROJ-123 with a link; the issue contains the INC-n link.
- Given the item already has an issue, when pushing again, then it is rejected with 409.
**S3 Sync back (REQ-9, 10, 11)**
- Given PROJ-123 is moved to Done in Jira, when the next poll runs, then the action item becomes Done by "Jira sync" and a timeline entry appears.
- Given the issue is closed with resolution "Won't Do", then the item becomes Won't do with the reason prefilled.
**S4 Jira down (REQ-13)**
- Given Jira times out, when a push is requested, then the action item remains usable and the failure is handed to `integration-resilience`.
**S5 Unmatched owner (REQ-12)**
- Given the owner's email has no Jira account, then the issue is created unassigned.

## Non-functional requirements
- **Security:** NFR-6 (REQ-1, 15, 18): token from secret store/env, encrypted at rest, never logged or returned; TLS only; Jira URL must be `https://*.atlassian.net` (blocks SSRF to internal hosts).
- **Isolation:** NFR-9 (REQ-13, 17).
- **Performance:** push request returns ≤ 500 ms p95 (enqueue only); sync latency REQ-9.
- **Accessibility:** WCAG 2.1 AA for the admin config screens and push/sync state controls; sync state not colour-only.
- **Audit:** REQ-15, REQ-10.

## Dependencies
- `action-item` – owns the item and statuses. Interface defined in `action-item/design.md` (reconciled): `getItemForSync(id)`, `recordSyncResult(id, {externalKey, externalUrl, syncState})`, `applyExternalStatus(id, status, reason, source)`, `listLinked(system, nonTerminalOnly)`.
- `integration-resilience` – retry/backoff, "sync failed" state, manual retry, timeline entry for failures. This module reports outcomes via a job interface it provides.
- `access-control` – identity and role. `incident-lifecycle` – incident ID/link for the issue body. `incident-timeline` – receives events.
- External: Jira Cloud REST API v3, Atlassian service account (A1).

## Assumptions / Open questions
- A-1: Authentication is Jira Cloud email + API token from a service account (not per-user OAuth). Q-1: acceptable, or is OAuth 2.0 (3LO) required?
- A-2: Sync back is polling every 60 s (no public inbound endpoint required). Q-2: is a webhook needed for faster sync?
- A-3: One-way sync: only status flows back; edits made in Jira to title/description/assignee are not synced. Q-3: confirm.
- A-4: Single Jira site and single project/issue type for the org.
- A-5: After the initial push, later edits to the action item in Incident Flow are not pushed (assumed out of scope). Q-4: confirm.
- A-6: Done/terminal statuses stop polling; a reopened Jira issue is not picked up unless "Done" items stay polled for 7 days (Q-5: desired?).
- Q-6: Does the Jira project require custom mandatory fields? (Mapping supports a fixed-value field list; confirm needed.)
- Q-7: Who maps the status "Won't Do": by Jira resolution name or status name? (Assumed resolution name, configurable.)
