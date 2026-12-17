---
module: incident-lifecycle
doc: design
status: draft
updated: 2026-12-17
---

# Incident Lifecycle — Design

## Overview and boundary
**Owns:** incident record (title, description, severity, status, services, resolution, archive flag, `commander_id` initial value), severity definitions, service catalog, lifecycle change history, lifecycle domain events.
**Consumes:** authenticated user + global role (`access-control`).
**Does not own:** timeline entries, responder list, notifications, list/search UI.
Tech stack is undecided (discovery: decided in system design); this design assumes a REST/JSON API over a relational database with an async job/outbox worker.

## Architecture
```mermaid
flowchart LR
  UI[Web UI] --> API[Lifecycle REST API]
  API --> AUTH[AuthZ guard]
  API --> SVC[Lifecycle service]
  SVC --> DB[(Relational DB)]
  SVC -->|same txn| OUT[(Outbox)]
  OUT --> WRK[Outbox worker]
  WRK --> TL[incident-timeline]
  WRK --> SL[Slack module]
  WRK --> JR[Jira module]
```
- **AuthZ guard:** resolves global role, and for IC-only actions checks `commander_id` or Admin.
- **Lifecycle service:** validation, state rules, optimistic locking, writes incident + change-log + outbox row in one transaction.
- **Outbox worker:** delivers events after commit with retry/backoff; consumer failure never touches the incident write (REQ-13).

## Data model
**incident**: `id` (PK, int), `public_id` (`INC-<id>`, unique, derived from a sequence), `title` (1–200), `description` (≤ 10 000), `severity` (FK severity.key), `status` (enum), `resolution_summary` (nullable ≤ 2000), `commander_id` (FK user), `declared_by` (FK user), `declared_at`, `resolved_at` (nullable), `archived_at` (nullable), `version` (int, optimistic lock), `created_at`, `updated_at` (UTC).
Constraints: status = Resolved ⇒ `resolution_summary` not null; no DELETE grant on the table.
Indexes: `(status, severity)`, `(archived_at)`, `(commander_id)`, unique `public_id`.

**incident_service**: `incident_id`, `service_id` (PK composite); ≥1 row enforced in service layer.

**service**: `id`, `name` (unique, case-insensitive), `active` (bool), `created_at`.

**severity**: `key` (SEV1..SEV4, PK), `description`, `updated_by`, `updated_at`.

**incident_change** (append-only audit; REQ-10): `id`, `incident_id`, `actor_id`, `at` (UTC), `type` (declared | severity | status | edit | resolve | reopen | archive | unarchive), `before` (JSON), `after` (JSON), `reason` (nullable). DB role has INSERT/SELECT only; update/delete blocked by trigger.

**catalog_audit**: same shape for service/severity admin edits.

**outbox**: `id`, `event_type`, `payload`, `created_at`, `delivered_at`, `attempts`.

## API / interfaces
All endpoints require an authenticated session. Errors: 400 validation (field map), 401, 403, 404, 409 stale version (body has current incident), 422 invalid transition/rule.

| Method & path | Roles | Request | Response |
|---|---|---|---|
| `POST /incidents` | Responder, Admin | `{title, description, severity, serviceIds[], commanderId}` | 201 incident; 422 if `commanderId` is the caller or not an active user |
| `GET /incidents/{publicId}` | any authed | – | incident + services + severity description |
| `PATCH /incidents/{publicId}` | IC, Admin | `{version, title?, description?, serviceIds?}` | 200 incident |
| `POST /incidents/{publicId}/severity` | IC, Admin | `{version, severity, reason?}` | 200 |
| `POST /incidents/{publicId}/status` | IC, Admin | `{version, status, reason?, resolutionSummary?}` | 200 (summary required if status = Resolved) |
| `POST /incidents/{publicId}/archive` / `unarchive` | Admin | `{version}` | 200 (only Resolved) |
| `GET /incidents/{publicId}/changes` | Admin, Responder | – | change history |
| `GET /severities` | any authed | – | 4 items |
| `PUT /severities/{key}` | Admin | `{description}` | 200 |
| `GET /services?active=` | any authed | – | list |
| `POST /services`, `PATCH /services/{id}` | Admin | `{name}` / `{name?, active?}` | 201/200; 409 duplicate name |

Internal contract: `isCommander(incidentId, userId): bool`; events below.
List/search endpoints belong to `incident-visibility`; it reads these tables/read model, not this API's write path.

## Key flows
**Declare:** validate → check role → allocate sequence ID → insert incident (status Investigating, commander = `commanderId` chosen by the declarer, must differ from the declarer and be an active user), services, change(`declared`), outbox(`incident.declared`) in one transaction → 201. Failure paths: validation 400; inactive/unknown service 422; IC equals declarer or inactive/unknown IC 422; transaction failure → nothing persisted.
**Change status:** load → authz (IC/Admin) → compare `version` (409 if stale) → rule check (Resolved needs summary; Resolved→active is reopen) → update + `version+1` + change row + outbox → 200. Same status requested → 422 "no change".
**Edit services:** same as above; removing the last service → 422.
**Delivery:** worker reads undelivered outbox rows in order per incident, calls consumers, marks delivered; on failure increments attempts with exponential backoff; stuck rows alert via logs/metric.

## Events produced
`incident.declared`, `incident.severity_changed`, `incident.status_changed`, `incident.resolved`, `incident.reopened`, `incident.edited`, `incident.archived`, `incident.unarchived`. Payload: `incidentId, publicId, actorId, at, before, after, reason`. Ordering per incident preserved by outbox id. Consumers must be idempotent (event id supplied). Consumed: none.

## Security and permissions
| Action | Admin | IC (this incident) | Responder | Stakeholder |
|---|---|---|---|---|
| Declare | ✔ | – | ✔ | ✘ |
| Change severity/status, resolve, edit | ✔ | ✔ | ✘ | ✘ |
| Archive | ✔ | ✘ | ✘ | ✘ |
| Manage catalog/severity text | ✔ | ✘ | ✘ | ✘ |
| Read | ✔ | ✔ | ✔ | ✔ |
Guard runs in the API layer for every route (NFR-5). Text fields are length-limited and output-escaped; parameterised queries only.

## Error handling and observability
Uniform error body `{code, message, fields?}`. Structured log per write: incident publicId, actor, action, outcome, latency. Metrics: write latency p95, 409 count, outbox backlog age, delivery failures. Health endpoint is shared app-level.

## Alternatives and decisions
- **ADR-1 Outbox vs direct calls:** direct calls couple request success to Slack/timeline (violates REQ-13). Chose transactional outbox.
- **ADR-2 Optimistic locking vs last-write-wins:** chose optimistic (`version`) so concurrent IC/Admin edits during an incident are not silently lost.
- **ADR-3 Audit table vs full event sourcing:** event sourcing is heavier than needed; a dedicated append-only change table satisfies FR-12/NFR-4.
- **ADR-4 Allow any status↔status:** FR-7 explicitly allows forward/back moves, so no transition matrix beyond Resolved rules.
- **ADR-5 Severity stored by key, description live:** admin edits apply everywhere (Q-3).

## Requirement mapping
| REQ | Design element |
|---|---|
| REQ-1 | `POST /incidents`, declare flow, incident/incident_service |
| REQ-2 | `public_id` sequence + unique index |
| REQ-3 | severity table, `GET/PUT /severities`, catalog_audit |
| REQ-4 | service table, `/services` endpoints, catalog_audit |
| REQ-5 | incident_service, service-active validation, `PATCH` |
| REQ-6 | status enum, status endpoint, reopen rule |
| REQ-7 | severity/status endpoints, AuthZ guard, incident_change |
| REQ-8 | resolution constraint + validation, status endpoint |
| REQ-9 | `PATCH /incidents`, incident_change(edit) |
| REQ-10 | incident_change append-only + DB privileges/trigger |
| REQ-11 | AuthZ guard, permission matrix |
| REQ-12 | no DELETE grant, `archived_at`, archive endpoints |
| REQ-13 | outbox + worker, events |
| REQ-14 | UTC columns, ISO-8601 serialization |
| REQ-15 | single-transaction writes, indexes, no sync integration calls |
| REQ-16 | `version` column, 409 response |

## Deviations (build, 2026-12-17)
- **IC must be an active Admin or Responder** (422 otherwise). The design only says "active user", but a Stakeholder IC could never pass the write guard.
- **Archived incidents reject severity/status/edit writes** (422 `archived`) until unarchived. Not specified; avoids a hidden incident being reopened.
- **Reopen clears `resolution_summary` and `resolved_at` on the incident**; the old summary is kept in `incident_change.before`.
- **`incident_change`/`catalog_audit` have a `seq` identity column** used for ordering, because timestamps can tie.
- **Append-only is enforced by triggers (UPDATE/DELETE), not by grants alone**, so it holds when the app role owns the tables. TRUNCATE is not blocked (it would break other modules' test fixtures that `TRUNCATE "user" CASCADE`).
- **Event envelope** is `{eventId, type, incidentId (numeric id), actorId, at, payload:{publicId, before, after, reason}}` to match the shared bus schema in CLAUDE.md; the design listed the fields flat.
- **Outbox claims only the earliest undelivered row per incident**, so per-incident order survives retries. A multi-event incident needs one pass per event (`drain` loops).
- **`errors.ts` imports `AppError` from `access-control/errors.js`** (not in its public index) because the shared error handler only formats that class.
- **No outbox worker is started in `server.ts`** until a consumer exists; events stay queued (delivering to a no-op would lose them).
- **Stale-version 409 body** is `{code, message, current}` where `current` includes `lastChange` (who/when).
