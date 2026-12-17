---
module: integration-resilience
doc: design
status: draft
updated: 2026-12-17
---

# Integration Resilience — Design

## Overview and boundary
**Owns:** delivery job store and state machine, dispatcher, delivery worker, adapter contract and registry, retry/backoff policy, circuit breaker, attempt history, sync-status API, admin failed-delivery API, `integration.*` events, integration metrics/alerts.
**Consumes:** domain events from `incident-lifecycle` (and later `incident-roles`, `action-item`, `incident-timeline`) through their outbox; user identity/role.
**Does not own:** what Slack/Jira calls do, message/field formats, credentials UI.
Stack-neutral like `incident-lifecycle`: REST/JSON, relational DB, in-process or separate worker processes polling the DB.

## Architecture
```mermaid
flowchart LR
  OUT[Outbox from other modules] --> DSP[Dispatcher]
  REG[Adapter registry] --> DSP
  DSP -->|create job per adapter| JOBS[(integration_delivery)]
  JOBS --> WRK[Delivery workers per integration]
  WRK --> CB[Circuit breaker]
  CB --> AD[Adapter: Slack / Jira]
  AD --> EXT[External API]
  WRK --> ATT[(delivery_attempt)]
  WRK -->|state change| EVT[integration.* events]
  EVT --> TL[incident-timeline]
  API[Sync-status + retry API] --> JOBS
  UI[Web UI] --> API
```
- **Dispatcher:** an outbox consumer. For each event it asks each registered adapter whether it subscribes (`subscribes(eventType)`), builds deliveries (`buildDeliveries(event)`), and inserts jobs idempotently. It only writes to the local DB, so its own outbox delivery virtually never fails.
- **Delivery worker:** one logical pool per integration; claims due jobs with `SELECT … FOR UPDATE SKIP LOCKED`, honours ordering and breaker state, calls the adapter with a timeout, records the attempt, applies the result.
- **Circuit breaker:** per integration; open after N consecutive retryable failures, jobs deferred (no attempt consumed) until a half-open probe succeeds.
- **Registry:** adapters register at startup; no framework changes for new integrations.

## Adapter contract (interface integrations plug into)
```
IntegrationAdapter {
  name: string                         // "slack" | "jira"
  subscribes(eventType): bool
  buildDeliveries(event): Delivery[]   // pure; no network
  deliver(delivery, ctx): DeliveryResult
  timeoutMs?: number                   // default 10000
  maxAttempts?: number                 // default 6
  maxConcurrency?: number              // default 5
}
Delivery   { targetKey, orderingKey, entityType, entityId, incidentId, payload }   // payload has no secrets
ctx        { attempt, idempotencyKey, deadline, getSecret(name) }
DeliveryResult =
  { outcome: "success", externalRef? }                // e.g. Jira key, Slack ts
| { outcome: "retryable", code, summary, retryAfterMs? }
| { outcome: "permanent", code, summary }
```
Rules: `deliver` must be idempotent for the same `idempotencyKey`; throw/timeouts are mapped to `retryable`; `summary` is human-readable and must contain no secrets; adapter may return `externalRef`, which the framework publishes in `integration.delivered` so the owner module (e.g. `action-item`) can store it.
Idempotency key = `integration:eventId:targetKey`.

## Data model
**integration_delivery**: `id`, `integration`, `event_id`, `target_key`, `ordering_key` (e.g. `incident:123`), `incident_id`, `entity_type`, `entity_id`, `payload` (JSON, secret-free), `idempotency_key` (unique), `state` (`pending | in_progress | retrying | succeeded | sync_failed | cancelled`), `attempts`, `next_attempt_at`, `last_error_code`, `last_error_summary`, `external_ref`, `failure_reported` (bool), `created_at`, `updated_at`, `version`.
Indexes: `(state, next_attempt_at)`, `(integration, state)`, `(incident_id, state)`, `(ordering_key, id)`, unique `idempotency_key`. No DELETE grant.

**delivery_attempt** (append-only): `id`, `delivery_id`, `started_at`, `duration_ms`, `outcome`, `error_code`, `error_summary`, `triggered_by` (`system` | user id).

**integration_breaker**: `integration` (PK), `state` (closed/open/half_open), `consecutive_failures`, `opened_at`, `next_probe_at`.

## State machine
`pending → in_progress → succeeded`; `in_progress → retrying` (retryable, attempts left) `→ in_progress`; `in_progress → sync_failed` (permanent or attempts exhausted); `sync_failed → pending` (manual retry, attempts reset); `pending/retrying/sync_failed → cancelled` (Admin). Only the worker holding the claim moves `in_progress`; manual retry on a non-`sync_failed` job → 409.
Backoff: delay = schedule[attempts-1] × (1 ± 0.2 jitter), or `retryAfterMs` if larger. Claim query picks only the oldest non-terminal job per `ordering_key` (REQ-10).

## API / interfaces
Errors: 401, 403, 404, 409 (invalid state), 422.

| Method & path | Roles | Response |
|---|---|---|
| `GET /incidents/{publicId}/integration-status` | Admin, Responder, IC | counts by state per integration + list of non-succeeded deliveries (id, integration, entity, state, last error code/summary, time) |
| `POST /integration-deliveries/{id}/retry` | Admin, Responder | 202; job → `pending`, attempts reset, attempt trigger = user |
| `GET /admin/integration-deliveries?integration=&state=&incidentId=&cursor=` | Admin | paged list |
| `POST /admin/integration-deliveries/{id}/cancel` | Admin | 200 |
| `GET /admin/integrations/health` | Admin | per integration: breaker state, queue depth, oldest pending age, 1 h failure rate |

Responses never include `payload` internals beyond what the UI needs, and never secrets. Internal: adapter registry API per contract above.

## Key flows
**Normal:** lifecycle commit (event in outbox) → dispatcher creates jobs → worker calls adapter → success → `succeeded`, store `externalRef`, publish `integration.delivered`.
**Outage:** attempt fails retryable → `retrying`, `next_attempt_at` set; breaker counts failures; after limit → `sync_failed`, `failure_reported = true`, publish `integration.sync_failed` → timeline + UI indicator.
**Auto recovery:** retry succeeds; if `failure_reported`, publish `integration.recovered`.
**Manual retry:** user POST retry → optimistic state check → `pending`, publish `integration.retry_requested` (actor = user) → worker run → success publishes `recovered`; failure returns to `sync_failed` with a new event only if the error changed or ≥ 1 min since last report (avoids timeline spam).
**Worker crash:** claims have a lease (e.g. 2× timeout); expired `in_progress` rows are re-claimed; idempotency key protects against duplicates.
**Breaker open:** claim skips that integration's jobs; queue grows; backlog alert fires; on probe success breaker closes and deferred jobs drain in order.
**Dispatcher failure:** its outbox delivery retries via lifecycle's outbox (idempotent on event id → unique idempotency key).

## Events
Produced: `integration.delivered`, `integration.sync_failed`, `integration.retry_requested`, `integration.recovered`, each with `incidentId, integration, entityType, entityId, deliveryId, actor (system|userId), code, summary, at`. Consumed: any event types adapters subscribe to (initially `incident.declared`, `incident.severity_changed`, `incident.status_changed`, `incident.resolved`, `incident.reopened`; later status updates, action-item events, timeline notes).

## Security and permissions
| Action | Admin | Responder / IC | Stakeholder |
|---|---|---|---|
| View incident sync status | ✔ | ✔ | ✘ (Q-2) |
| Retry | ✔ | ✔ | ✘ |
| Admin list/cancel/health | ✔ | ✘ | ✘ |
Role check on every route (NFR-5). Secrets only via `ctx.getSecret`, never in payload; error summaries pass through a redactor (token patterns, `Authorization` headers, URLs with credentials). Provider response bodies are not persisted.

## Error handling and observability
Error codes: `TIMEOUT`, `NETWORK`, `RATE_LIMITED`, `AUTH_FAILED`, `NOT_FOUND`, `VALIDATION`, `PROVIDER_5XX`, `UNKNOWN`. `AUTH_FAILED`, `NOT_FOUND`, `VALIDATION` default to permanent unless the adapter says otherwise. Logs: structured, one line per attempt (deliveryId, integration, attempt, outcome, duration, code). Metrics: queue depth, oldest pending age, attempts, failure rate, `sync_failed` count, breaker state, attempt latency per integration. Alerts: oldest pending > 10 min, breaker open > 5 min, `sync_failed` count rising. Health endpoint: worker heartbeat only; integration outage does not fail health (NFR-11).

## Alternatives and decisions
- **ADR-1 DB-backed queue vs external broker:** the DB already exists and scale is small (NFR-3); avoids a new dependency that could itself fail (NFR-1). Revisit if load grows.
- **ADR-2 Framework as outbox consumer vs adapters reading outbox directly:** one place for retry, breaker and metrics; adapters stay thin.
- **ADR-3 Per-job state vs reusing lifecycle outbox retry:** lifecycle retry guarantees delivery to the dispatcher; per-integration, per-target state is needed for UI "sync failed" and manual retry.
- **ADR-4 Circuit breaker defers rather than fails jobs:** during a long outage attempts shouldn't be burned by probes; jobs wait and then drain.
- **ADR-5 Ordering by key:** Slack status posts and Jira updates make sense only in order.
- **ADR-6 At-least-once + idempotency vs exactly-once:** exactly-once isn't achievable across Slack/Jira; adapters dedupe using the key (e.g. Jira lookup by label, Slack message metadata).

## Requirement mapping
| REQ | Design element |
|---|---|
| REQ-1 | Async dispatcher/worker; no calls in request path |
| REQ-2 | Dispatcher, `integration_delivery`, outbox consumption, lease re-claim |
| REQ-3 | Worker call deadline, `timeoutMs` |
| REQ-4 | Backoff policy, result classification, `Retry-After` |
| REQ-5 | State machine → `sync_failed` |
| REQ-6 | `integration-status` API + UI indicator |
| REQ-7 | `POST …/retry`, permission table |
| REQ-8 | `integration.*` events to timeline |
| REQ-9 | `idempotency_key` unique, adapter contract rule |
| REQ-10 | `ordering_key` claim rule |
| REQ-11 | Per-integration pools/concurrency, circuit breaker |
| REQ-12 | Redactor, no payload secrets, `getSecret` |
| REQ-13 | Logs, metrics, alerts, health rule |
| REQ-14 | Adapter contract + registry |
| REQ-15 | Admin list/cancel/health endpoints |
| REQ-16 | `delivery_attempt`, no DELETE grant |
| REQ-17 | Role checks on all routes |
