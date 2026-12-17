---
module: action-item
doc: design
status: draft
updated: 2026-12-17
---

# Action Item — Design

## Overview and boundary
**Owns:** action item record, its change log, per-incident and cross-incident queries, reserved Jira sync fields, action-item domain events.
**Consumes:** user identity/role (`access-control`), the `incident` table/ID (`incident-lifecycle`).
**Does not own:** Jira calls and retry (`jira-integration`), timeline entries, incident state.
Same assumed stack as `incident-lifecycle`: REST/JSON, relational DB, transactional outbox + worker (shared with that module).

## Architecture
```mermaid
flowchart LR
  UI[Web UI] --> API[Action-item REST API]
  API --> AUTH[AuthZ guard]
  API --> SVC[Action-item service]
  SVC --> DB[(Relational DB)]
  SVC -->|same txn| OUT[(Outbox)]
  OUT --> WRK[Outbox worker] --> TL[incident-timeline]
  JI[jira-integration] -->|internal interface| SVC
```
- **Service:** validation, status rules, optimistic locking; writes item + change row + outbox row in one transaction.
- **Internal interface:** in-process functions (no public route) so Jira integration cannot be called by browsers.

## Data model
**action_item**: `id` (PK), `public_id` (`AI-<id>`, unique), `incident_id` (FK incident, not null), `title` (1–200), `description` (≤ 5000, nullable), `owner_id` (FK user, not null), `due_date` (date, not null), `priority` (low|medium|high), `status` (open|in_progress|done|wont_do), `status_reason` (nullable ≤ 1000), `completed_at` (nullable, UTC; set when status = done, cleared on reopen), `external_key` (nullable), `external_url` (nullable), `sync_state` (none|pending|synced|failed, default none), `sync_error` (nullable ≤ 500, no secrets), `created_by`, `created_at`, `updated_at`, `version` (int).
Constraints: status = wont_do ⇒ `status_reason` not null/blank; no DELETE grant.
Indexes: `(owner_id, status, due_date)` for "my items", `(status, due_date)` for overdue, `(incident_id, status)`, unique `public_id`, unique partial `external_key` where not null.

**action_item_change** (append-only; REQ-9): `id`, `action_item_id`, `incident_id`, `actor_id` (nullable), `actor_type` (user|system), `actor_label` (e.g. `jira-sync`), `at` (UTC), `type` (created | edited | status | sync), `before`/`after` (JSON), `reason`. Insert/select only; update/delete blocked by trigger.

Outbox table is the one defined in `incident-lifecycle` (shared).

## API / interfaces
Auth required everywhere. Errors: 400 validation (field map), 401, 403, 404, 409 stale version (body has current item), 422 rule violation.

| Method & path | Roles | Request | Response |
|---|---|---|---|
| `POST /incidents/{publicId}/action-items` | Responder, Admin | `{title, description?, ownerId, dueDate, priority}` | 201 item |
| `GET /incidents/{publicId}/action-items?status=` | any authed | – | list |
| `GET /action-items/{publicId}` | any authed | – | item incl. sync fields |
| `PATCH /action-items/{publicId}` | Responder, Admin | `{version, title?, description?, ownerId?, dueDate?, priority?}` | 200 item |
| `POST /action-items/{publicId}/status` | Responder, Admin | `{version, status, reason?}` (reason required for wont_do) | 200 item |
| `GET /action-items?owner=me\|{userId}&status=&overdue=true&incident=&sort=&page=&size=` | any authed | – | paged list with incident `publicId`/title |
| `GET /action-items/{publicId}/changes` | any authed | – | change history |

`overdue=true` means `due_date < current UTC date AND status IN (open, in_progress)`. Default sort: overdue first, then due date ascending, then priority.

**Internal interface (for jira-integration)**
- `getItemForSync(id)` → fields to push.
- `recordSyncResult(id, {externalKey?, externalUrl?, syncState, syncError?})` → writes sync fields, change row (type `sync`), outbox event `action_item.sync_changed`; never touches status.
- `applyExternalStatus(id, status, reason?)` → same rules/audit as the status route, actor_type = system, label `jira-sync`; no version check (last Jira state wins, logged).
- `listLinked(system, nonTerminalOnly)` → items with an external link, for the Jira sync poll (read-only; added to match jira-integration).

## Key flows
**Create:** validate (owner active, due date valid, role) → incident must exist (any status/archive state) → insert item (open) + change(created) + outbox(`action_item.created`) in one txn → 201. Failure: validation 400; unknown incident 404; owner inactive/unknown 422; txn failure persists nothing.
**Status change:** load → authz → version check (409) → rule check (wont_do needs reason; same status → 422) → update, set/clear `completed_at`, change + outbox (`status_changed`, plus `completed` when new status is done) → 200.
**My items / overdue:** single indexed query joined to incident for display fields; paginated; no N+1.
**Jira sync (failure path):** `recordSyncResult(failed)` stores state and error and emits `sync_changed`; item remains fully editable (FR-40).
**Delivery:** shared outbox worker; consumers idempotent via event id; ordered per incident.

## Events produced
`action_item.created`, `action_item.edited`, `action_item.status_changed`, `action_item.completed`, `action_item.sync_changed`. Payload: `eventId, itemId, itemPublicId, incidentId, actorId|actor, at, before, after, reason`. Consumed: none (reads incident table directly for existence).

## Security and permissions
| Action | Admin | Responder | Stakeholder |
|---|---|---|---|
| Create / edit / change status | ✔ | ✔ | ✘ |
| Read items and history | ✔ | ✔ | ✔ |
| Internal sync interface | in-process only (jira-integration) | | |
Guard on every route (NFR-5). Parameterised queries; text escaped on output; `sync_error` sanitised so tokens or URLs with credentials are never stored (NFR-6).

## Error handling and observability
Uniform error body `{code, message, fields?}`. Structured log per write (item, incident, actor, action, outcome, latency). Metrics: write p95, list p95, 409 rate, count of items in `sync_state = failed`.

## Alternatives and decisions
- **ADR-1 Reuse the lifecycle outbox** instead of a second event mechanism: one delivery guarantee, one worker.
- **ADR-2 Any status → any status:** mirrors incident status freedom (FR-7 style) and the discovery flow; only Won't do carries a rule.
- **ADR-3 Sync fields on the item, not in a separate table:** needed in every list/detail read and trivially small; sync history lives in `action_item_change`.
- **ADR-4 Internal interface instead of public routes for Jira:** keeps FR-40 isolation and avoids exposing system-actor writes.
- **ADR-5 `due_date` as a date:** avoids timezone shifts; overdue computed against UTC date (A-4).
- **ADR-6 `applyExternalStatus` skips optimistic lock:** an external source of truth should not be rejected with 409; the change is audited.

## Requirement mapping
| REQ | Design element |
|---|---|
| REQ-1 | `POST /incidents/{id}/action-items`, create flow, action_item |
| REQ-2 | `PATCH`, action_item_change(edited) |
| REQ-3 | status enum, status route, wont_do constraint |
| REQ-4 | create/status flows do not read incident status or `archived_at` |
| REQ-5 | `GET /incidents/{id}/action-items`, index `(incident_id, status)` |
| REQ-6 | `GET /action-items?owner=me`, index `(owner_id,status,due_date)` |
| REQ-7 | `overdue=true` query, index `(status,due_date)` |
| REQ-8 | outbox rows in same txn, events list |
| REQ-9 | action_item_change append-only, trigger, actor fields |
| REQ-10 | AuthZ guard, permission matrix |
| REQ-11 | sync columns, `recordSyncResult` |
| REQ-12 | `applyExternalStatus` |
| REQ-13 | no DELETE grant, wont_do status |
| REQ-14 | `version` column, 409 |
| REQ-15 | UTC timestamp columns, `due_date` date type |
| REQ-16 | indexes, pagination, single-transaction writes |
