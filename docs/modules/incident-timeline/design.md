---
module: incident-timeline
doc: design
status: draft
updated: 2026-12-17
---

# Incident Timeline — Design

## Overview and boundary
**Owns:** `timeline_entry`, `status_update`, event consumption bookkeeping, Markdown export, events `incident.status_update_posted`.
**Consumes:** lifecycle (and other modules') events via the outbox; incident header data (read-only); identity/role from `access-control`.
**Does not own:** incident state, people, Slack posting, page layout/live refresh.
Stack-neutral like `incident-lifecycle`: REST/JSON over a relational DB, with the shared outbox worker.

## Architecture
```mermaid
flowchart LR
  OUT[(Outbox: lifecycle, roles, action-item, integrations)] --> CON[Event consumer]
  CON --> TE[(timeline_entry)]
  UI[Web UI] --> API[Timeline REST API]
  API --> AUTH[AuthZ guard]
  API --> SVC[Timeline service]
  SVC --> TE
  SVC --> SU[(status_update)]
  SVC -->|same txn| OUT2[(Outbox: status_update_posted)]
  OUT2 --> SLK[slack-integration]
  API --> EXP[Markdown exporter]
  EXP --> TE
  EXP --> SU
```
- **Event consumer:** maps an event to an entry, inserts with unique `source_event_id`; duplicates are ignored (REQ-3). Unknown types become generic entries; malformed events go to a dead-letter log and processing continues.
- **Timeline service:** validation, backdating rule, corrections, status-update posting.
- **Exporter:** pure function over stored rows; deterministic output.

## Data model
**timeline_entry** (append-only): `id`, `seq` (bigserial, global monotonic), `incident_id` (FK), `kind` (`system` | `note` | `correction`), `event_type` (nullable, e.g. `incident.status_changed`), `actor_id` (nullable for system without actor), `occurred_at` (UTC), `recorded_at` (UTC, server set), `body` (text ≤ 4000, rendered summary for system, user text for note/correction), `payload` (JSON, event data), `corrects_entry_id` (nullable FK, required when kind = correction), `source_event_id` (nullable, unique).
Constraints: kind=correction ⇒ `corrects_entry_id` not null and same `incident_id`; kind=note ⇒ `actor_id` not null; no UPDATE/DELETE grant plus trigger (REQ-1).
Indexes: `(incident_id, occurred_at, seq)`, unique `source_event_id`, `(corrects_entry_id)`.

**status_update**: `id`, `incident_id`, `actor_id`, `posted_at` (UTC), `status_snapshot` (enum same as lifecycle), `message` (≤ 2000), `entry_id` (the system entry created for it). Append-only. Index `(incident_id, posted_at)`.

"Corrected by" is derived: entries where `corrects_entry_id` = X. No mutation of X.

## API / interfaces
Errors: 400 validation, 401, 403, 404, 422 rule (archived, backdate), 429 optional rate limit.

| Method & path | Roles | Request | Response |
|---|---|---|---|
| `GET /incidents/{publicId}/timeline?since=<seq>&limit=200&cursor=` | Admin, Responder | – | entries ordered by `occurred_at, seq`; `nextCursor`, `maxSeq` |
| `POST /incidents/{publicId}/timeline/notes` | Admin, Responder | `{body, occurredAt?}` | 201 entry |
| `POST /incidents/{publicId}/timeline/{entryId}/corrections` | Admin, Responder | `{body, occurredAt?}` | 201 entry |
| `GET /incidents/{publicId}/updates?since=` | any authed | – | updates newest first |
| `POST /incidents/{publicId}/updates` | Admin, Responder | `{message}` | 201 update |
| `GET /incidents/{publicId}/export.md` | Admin, Responder | `include=timeline,updates` (default both) | `text/markdown`, `Content-Disposition: attachment; filename=INC-n-timeline.md` |

`since` is by `seq` (not time) so backdated entries are never missed by pollers (REQ-14). The consumer contract is `handle(event{eventId,type,incidentId,actorId?,at,payload})`.

## Key flows
**System entry:** event delivered → consumer maps type → insert with `source_event_id` (conflict ⇒ ack and skip) → ack. Failure to insert ⇒ no ack, retried by the worker; later events of other incidents unaffected; per-incident order follows outbox order.
**Manual note:** authz → incident exists, not archived (REQ-15) → validate body, `occurredAt` ∈ [`declared_at`, now+60 s skew] → insert note with `recorded_at = now()` → 201.
**Correction:** same as note plus target entry must exist in the same incident → insert kind=correction.
**Status update:** authz → incident not archived → read current status → in one transaction insert `status_update`, a system entry `status_update.posted`, and outbox `incident.status_update_posted` → 201. Slack consumes the outbox; if Slack is down, the post is unaffected (REQ-8) and `integration-resilience` surfaces "sync failed".
**Export:** authz → load header, entries (ordered), updates → render: header (ID, title, severity, status, services, declared/resolved UTC), `## Status updates`, `## Timeline` with `- 2026-12-17T10:02:11Z — <actor> — <text>`; corrections rendered as `↳ correction of <entry ref>`; user text escaped (backslash-escape Markdown control chars, strip HTML).

## Events
**Consumed:** `incident.declared|severity_changed|status_changed|resolved|reopened|edited|archived|unarchived` (lifecycle); `incident.commander_changed`, `incident.responder_added|removed` (roles, planned); `action_item.created|status_changed|completed` (action-item, planned); `integration.sync_failed|sync_recovered` (integrations, planned). Entry body text is rendered from payload with a per-type template; unmapped types use a generic template (A-5).
**Produced:** `incident.status_update_posted` `{eventId, incidentId, publicId, updateId, actorId, at, status, message}`.

## Security and permissions
| Action | Admin | Responder | Stakeholder |
|---|---|---|---|
| Read timeline / export | ✔ | ✔ | ✘ |
| Add note / correction | ✔ | ✔ | ✘ |
| Post status update | ✔ | ✔ | ✘ |
| Read status updates | ✔ | ✔ | ✔ |
Guard on every route (NFR-5). The updates endpoint returns only message, status, time, author display name. Export and timeline responses are never served to Stakeholders even if the incident ID is known.

## Error handling and observability
Uniform error body `{code, message, fields?}`. Metrics: consumer lag, dead-letter count, duplicate-event count, write latency p95, export duration. Logs: incident publicId, actor, action, entry id (never full note bodies at info level).

## Alternatives and decisions
- **ADR-1 Separate `status_update` table vs flag on entries:** separate tables keep the Stakeholder-facing query and permission simple and make leaking internal notes structurally impossible.
- **ADR-2 Order by `occurred_at` with `seq` cursor:** user-visible order needs backdating, polling needs monotonic cursor; two keys serve both.
- **ADR-3 Corrections as new rows, not soft edits:** meets FR-24 and keeps full history.
- **ADR-4 Idempotency via unique `source_event_id`:** simplest at-least-once-safe approach; matches the outbox contract.
- **ADR-5 Escape on export instead of allowing Markdown in notes:** safe by default (Q-1).
- **ADR-6 Posting a status update does not change incident status:** avoids dual meaning; status changes stay in `incident-lifecycle`.

## Requirement mapping
| REQ | Design element |
|---|---|
| REQ-1 | append-only `timeline_entry`, grants + trigger, no edit/delete routes |
| REQ-2 | event consumer, per-type templates, consumed event list |
| REQ-3 | unique `source_event_id`, dead-letter, per-incident outbox order |
| REQ-4 | `POST .../notes`, backdating rule, `occurred_at`/`recorded_at` |
| REQ-5 | `corrects_entry_id`, corrections endpoint, derived "corrected by" |
| REQ-6 | `status_update` table, `POST .../updates`, snapshot + system entry |
| REQ-7 | route permissions, separate tables, permission matrix |
| REQ-8 | outbox row in same transaction, `incident.status_update_posted` |
| REQ-9 | Markdown exporter, `export.md` |
| REQ-10 | AuthZ guard, matrix |
| REQ-11 | `actor_id`, UTC columns, ISO-8601 serialization |
| REQ-12 | index `(incident_id, occurred_at, seq)`, ordering rule |
| REQ-13 | single-transaction writes, no sync integration calls |
| REQ-14 | `since=<seq>` and `maxSeq` |
| REQ-15 | archived check in service; Resolved allowed |


## Deviations (incident-timeline build, 2026-12-17)
1. **Own outbox table.** `incident.status_update_posted` is written to `timeline_outbox` (same shape as `incident_outbox`), in the same transaction as the update and its system entry. This matches the separate OUT2 box in the architecture diagram. Slack's worker reads it with `deliverPending`/`startOutboxWorker` from this module. Malformed events go to a new `timeline_dead_letter` table (the design only said "dead-letter log").
2. **Append-only by trigger only.** `timeline_entry`, `status_update` and `timeline_dead_letter` reject UPDATE/DELETE through triggers (same as incident-lifecycle); no separate role grants, because the app role and owner role are not separated yet.
3. **`status_update` has a `seq` column** so `GET /updates?since=<seq>` is a stable cursor like the timeline. The response also carries `maxSeq`. `since` on both routes is a seq, never a time.
4. **`maxSeq` is read before the page** and is meant to be taken from the first page when paging. At worst an entry is returned twice (clients dedupe by id); one is never missed.
5. **Correction FK is composite** `(corrects_entry_id, incident_id) -> timeline_entry(id, incident_id)`, so the database itself enforces "same incident" (the service answers 404 for both a missing and a foreign target).
6. **Actor text is not stored in system entry bodies.** The body holds the event text; the actor is `actor_id` and is resolved to a display name when read.
7. **Status snapshot is read just before the write transaction**, not inside it, because the incident lives in another module's store. A status change landing in between yields a snapshot that is at most one change old.
8. **Consumer parks events whose actor is not a user** (foreign-key failure) in the dead-letter table and acks them; any other storage failure is thrown so the worker retries.
9. **UI placement.** The timeline, notes, updates and export live on their own page `/incidents/:publicId/timeline` (a route added to `App.tsx`). They are not embedded in incident-lifecycle's `IncidentPage`, which belongs to another module; `incident-visibility` will embed the components (T-26's `useTimeline` hook polls with `since`).
10. **Export entry references** are `[#<seq>]` after each line, so "correction of #n" / "corrected by #n" can be followed in the file.
