---
module: incident-roles
doc: design
status: draft
updated: 2026-12-17
---

# Incident Roles — Design

## Overview and boundary
**Owns:** responder list, role labels, IC handoff operation, role-change log, people-summary read, role events.
**Consumes:** `incident` row and `commander_id` column, `isCommander()`, authz guard, outbox (all `incident-lifecycle`); user directory (`access-control`).
**Boundary decision:** the column `incident.commander_id` stays in lifecycle's schema (keeps `isCommander` unchanged, REQ-9). After declaration this module is its only writer, via a single `changeCommander` function inside one transaction. It does **not** bump `incident.version`, so a handoff never causes a spurious 409 on a concurrent status/severity edit.
Stack-neutral like lifecycle: REST/JSON, relational DB, outbox.

## Architecture
```mermaid
flowchart LR
  UI[People panel] --> API[Roles REST API]
  API --> GUARD[AuthZ guard - lifecycle]
  API --> SVC[Roles service]
  SVC --> DIR[User directory - access-control]
  SVC --> DB[(incident, incident_responder, role_change)]
  SVC -->|same txn| OUT[(Outbox - lifecycle)]
  OUT --> TL[incident-timeline]
  OUT --> SL[slack-integration]
```
- **Roles service:** validation, eligibility check, compare-and-set on IC, writes + log + outbox in one transaction.
- **People read:** joins incident, responders and user directory; derives `active` at read time (REQ-8, no event needed).

## Data model
**incident (lifecycle-owned):** `commander_id` NOT NULL FK user. Written here after declaration.

**incident_responder:** `id`, `incident_id` FK, `user_id` FK, `label` (nullable, ≤ 40), `added_by`, `added_at`, `removed_by` (nullable), `removed_at` (nullable). Unique partial index `(incident_id, user_id) WHERE removed_at IS NULL`. Invariant (service-enforced): the current IC has no active row here; on handoff the previous IC gets a row (A-2) and the new IC's row is closed.

**role_change** (append-only, INSERT/SELECT only, update/delete blocked like `incident_change`): `id`, `incident_id`, `actor_id`, `at` (UTC), `type` (commander_changed | responder_added | responder_removed | label_changed), `subject_user_id`, `before` (JSON), `after` (JSON), `note` (nullable ≤ 500).
Indexes: `(incident_id, at)`, `incident_responder(incident_id) WHERE removed_at IS NULL`.

## API / interfaces
Auth required. Errors: 400 validation, 401, 403, 404, 409 conflict, 422 rule violation.

| Method & path | Roles | Request | Response |
|---|---|---|---|
| `GET /incidents/{publicId}/people` | any authed | – | `{commander:{user, active}, responders:[{user, active, label, addedAt}]}` |
| `PUT /incidents/{publicId}/commander` | IC, Admin | `{toUserId, expectedCommanderId, note?}` | 200 people; 409 if expected ≠ current; 422 invalid/ineligible/same target |
| `POST /incidents/{publicId}/responders` | IC, Admin | `{userId, label?}` | 201; 409 already a responder; 422 ineligible or user is IC |
| `PATCH /incidents/{publicId}/responders/{userId}` | IC, Admin | `{label}` (null clears) | 200 |
| `DELETE /incidents/{publicId}/responders/{userId}` | IC, Admin | – | 204; 422 if user is IC |
| `GET /incidents/{publicId}/people/changes` | any authed | – | role-change history |

Eligible = active user with global role Responder or Admin (`access-control` directory lookup `getUsers(ids)`; picker uses its search). All writes on archived incidents → 422 (REQ-14).
Contract kept: `isCommander(incidentId, userId): bool` reads `incident.commander_id`; unchanged.

## Key flows
**Handoff:** authz (IC/Admin) → lock incident row → compare `expectedCommanderId` with `commander_id` (409) → check target ≠ current, eligible (422) → set `commander_id`; close target's responder row; insert previous IC as responder; insert `role_change`; outbox `incident.commander_changed` → commit → 200. Failure at any step rolls back everything, so there is never zero or two ICs (REQ-1).
**Inactive IC:** IC's user marked inactive in `access-control` → next `GET /people` shows `active:false`; the Admin calls the same handoff endpoint (Admin passes authz even though not IC).
**Add / remove / label:** authz → archived check → eligibility/uniqueness → write + log + outbox.
**Delivery failure:** handled by lifecycle's worker (retry, backoff, idempotent by event id); never in request path.

## Events produced
`incident.commander_changed {from, to, note}`, `incident.responder_added {userId, label}`, `incident.responder_removed {userId, label}`, `incident.responder_label_changed {userId, before, after}`. Common fields: event id, incidentId, publicId, actorId, at. Consumed: none (inactive IC derived at read time).

## Security and permissions
| Action | Admin | IC | Responder | Stakeholder |
|---|---|---|---|---|
| Read people / history | ✔ | ✔ | ✔ | ✔ |
| Hand off command | ✔ | ✔ | ✘ | ✘ |
| Add/remove responder, label | ✔ | ✔ | ✘ | ✘ |
Guard in API layer on every route. Label escaped on output; parameterised queries.

## Error handling and observability
Same error body as lifecycle (`{code,message,fields?}`); 409 body includes the current IC. Logs per write: incident, actor, action, outcome. Metrics: handoff count, 409 rate, write latency p95, incidents with inactive IC (gauge).

## Alternatives and decisions
- **ADR-1 Keep `commander_id` on incident vs separate role table:** keeps `isCommander` and lifecycle queries trivial and guarantees exactly-one by NOT NULL column; chosen.
- **ADR-2 Compare-and-set vs `incident.version`:** CAS on IC avoids coupling to lifecycle edits.
- **ADR-3 Derive inactive at read time vs consume `user.deactivated`:** no new cross-module event or stale flag; chosen.
- **ADR-4 Soft-remove responders vs delete:** keeps history for postmortem and audit (NFR-4).
- **ADR-5 Immediate handoff vs acceptance:** acceptance adds a state that can strand an incident without a working IC; deferred (Q-3).

## Requirement mapping
| REQ | Design element |
|---|---|
| REQ-1 | NOT NULL `commander_id`, handoff transaction invariant |
| REQ-2 | `PUT /commander`, eligibility check |
| REQ-3 | `role_change` row + `incident.commander_changed` |
| REQ-4 | `POST /responders`, unique partial index |
| REQ-5 | `DELETE /responders`, soft remove, IC guard |
| REQ-6 | `PATCH /responders/{userId}` |
| REQ-7 | `GET /people` |
| REQ-8 | read-time `active` flag, Admin handoff path |
| REQ-9 | `commander_id` unchanged semantic, `isCommander` |
| REQ-10 | AuthZ guard, permission matrix |
| REQ-11 | `role_change` append-only |
| REQ-12 | outbox events |
| REQ-13 | `expectedCommanderId` CAS, row lock |
| REQ-14 | archived check |
| REQ-15 | single transaction, indexes, no sync integrations |

## Deviations (build, 2026-12-17)
- **History is Admin/Responder only.** `GET /people/changes` returns 403 to Stakeholders (the matrix said "any authed"). Reason: the user decided Stakeholders see status updates only, not change history (docs/CONTEXT.md, lifecycle Q-4). `GET /people` stays open to Stakeholders.
- **Own store port.** Roles has its own `RolesStore` (Knex and in-memory) so it does not edit lifecycle's `Store`. The Knex store writes `incident.commander_id` and `incident_outbox` with SQL on the same transaction. The in-memory store sits on lifecycle's `MemoryStore` (test-only).
- **Event types are wider than lifecycle's `EventType` union.** Role events are written into `incident_outbox` (a text column) with a cast; consumers must switch on `type` as a string. Lifecycle's TypeScript union was not changed (not our module).
- **Extra response field.** `GET /people` also returns `archived` so the UI can disable controls without a second call.
- **Event payload shapes** (envelope as lifecycle: `{eventId,type,incidentId,actorId,at,payload}`): `commander_changed {publicId,from,to,note}`, `responder_added {publicId,userId,label}`, `responder_removed {publicId,userId,label}`, `responder_label_changed {publicId,userId,before,after}`.
- **Picker limitation.** The user lookup from access-control returns id, name and email only (no role), so the add-responder and hand-off pickers cannot hide Stakeholders; the server rejects them with 422 and the message is shown.
- **Index.** `role_change` is indexed on `(incident_id, seq)` instead of `(incident_id, at)`, because history is read in `seq` order.
