---
module: integration-resilience
doc: spec
status: draft
updated: 2026-12-17
---

# Integration Resilience — Spec

## Purpose
Shared framework that delivers calls to external systems (Slack, Jira) asynchronously, with time limits, retries and backoff, so an outage of an integration never blocks or fails a core incident action. When delivery ultimately fails, it shows "sync failed" in the UI, lets a user retry, and logs the failure and recovery to the incident timeline.

## Problem / goal
Slack and Jira will be down or slow exactly when incidents happen. Core actions (declare, status change, notes, action items) must stay fast and succeed regardless (FR-40, NFR-9), while users must still see which external syncs did not happen and be able to fix them.

## Users / personas
- **Responder / IC** – sees "sync failed", retries manually.
- **Admin** – sees all failed deliveries, integration health, retries.
- **Stakeholder** – read-only; sees no retry controls.
- **Integration module developers** (slack-integration, jira-integration) – plug adapters into this framework.

## Scope
**In scope:** delivery job store and dispatcher, adapter plug-in contract, timeouts, retry/backoff/jitter, error classification, per-integration isolation and circuit breaker, idempotency, per-target ordering, sync-failed state, manual retry (API + UI), timeline events for failure/recovery/retry, admin failed-delivery view, metrics/logs/alerts, secret redaction.

**Out of scope:** the Slack and Jira API logic, field mapping and message formats (`slack-integration`, `jira-integration`), inbound webhooks/Jira→app sync parsing, timeline rendering (`incident-timeline`), credentials storage UI, the lifecycle outbox itself (`incident-lifecycle`).

## Requirements
| ID | Requirement | Priority | Source |
|---|---|---|---|
| REQ-1 | No external call is made inside a core request. A core write succeeds or fails independent of any integration's state. | Must | FR-40, NFR-9 |
| REQ-2 | For each domain event an adapter subscribes to, a durable delivery job is created automatically; jobs survive restarts and are never lost once the event is committed. | Must | FR-40, NFR-9 |
| REQ-3 | Every adapter call is time-boxed (default 10 s, per-adapter override); a timeout counts as a retryable failure. | Must | NFR-9 |
| REQ-4 | Failed deliveries are retried with exponential backoff and jitter up to a max attempts limit (default 6 attempts: 10 s, 1 m, 5 m, 15 m, 1 h). Adapters classify results as success, retryable or permanent; rate-limit responses honour `Retry-After`. | Must | FR-40, NFR-9 |
| REQ-5 | A job that exhausts attempts or fails permanently moves to `sync_failed` and stays there until retried or cancelled. | Must | FR-40 |
| REQ-6 | The UI shows a "sync failed" indicator on the affected incident / action item with integration name, failure time and a short, secret-free reason. | Must | FR-40 |
| REQ-7 | Responder, IC or Admin can manually retry a `sync_failed` delivery; retry resets attempts, runs once at a time per job, and is attributed to the user. Stakeholders cannot. | Must | FR-40, NFR-5 |
| REQ-8 | Entering `sync_failed`, a successful manual retry, and recovery after retries each produce a timeline event (`integration.sync_failed`, `integration.retry_requested`, `integration.recovered`) with integration name, target and attributed actor (system or user). | Must | FR-40, FR-22 |
| REQ-9 | Delivery is at-least-once with an idempotency key per (integration, source event, target); adapters must be idempotent and the framework never creates two active jobs for the same key. | Must | NFR-9 |
| REQ-10 | Deliveries for the same (incident, integration) are executed in event order; a stuck earlier job must not silently reorder later ones. | Should | design-derived |
| REQ-11 | A slow or failing integration cannot delay another integration or core actions: separate concurrency limits per integration and a circuit breaker that defers jobs without burning attempts while open. | Should | NFR-9 |
| REQ-12 | Tokens, credentials and raw provider responses never appear in jobs, logs, API responses or UI; errors are stored as code + redacted summary. | Must | NFR-6 |
| REQ-13 | Structured logs, metrics (queue depth, oldest pending age, attempts, failures, breaker state, per integration) and alerts (backlog age, breaker open, high failure rate); the app health endpoint reports worker liveness but integration outages do not mark the app unhealthy. | Must | NFR-11 |
| REQ-14 | A documented adapter contract: register, declare subscribed events, build a delivery from an event, deliver, classify errors, declare timeout. New integrations need no change to framework code. | Must | design-derived |
| REQ-15 | Admin can list failed and pending deliveries, filter by integration, state and incident, and retry them. | Should | FR-40 |
| REQ-16 | Every attempt is recorded (time, duration, outcome, error code, trigger) and kept for the life of the incident (no hard delete). | Should | NFR-4, NFR-12 |
| REQ-17 | All reads and retries are authorized server-side per role. | Must | NFR-5 |

## Scenarios and acceptance criteria
**S1 Slack down during status change (REQ-1, 2, 4, 5, 8)**
- Given Slack is unreachable, when the IC changes status, then the change succeeds within 500 ms, a delivery job is created, retries run per the backoff schedule, and after the last attempt the job is `sync_failed` and the timeline shows "Slack sync failed".

**S2 Manual retry (REQ-7, 8)**
- Given a `sync_failed` Jira push, when a Responder clicks Retry and Jira is back, then the job succeeds, the indicator clears, and the timeline shows retry requested by the user and "recovered".

**S3 Auto recovery (REQ-4, 8)**
- Given Slack fails twice then succeeds, when the third attempt runs, then the job is `succeeded`; no sync-failed event is logged; a recovered event is logged only if a failure was already shown.

**S4 Isolation (REQ-11)**
- Given Jira is timing out on every call, when Slack deliveries are queued, then Slack deliveries complete on time.

**S5 Permanent error (REQ-4, 5, 6)**
- Given Jira returns "project not found", when delivered, then it is marked permanent, goes straight to `sync_failed` with reason "Jira project not found", with no further retries.

**S6 Role limits (REQ-7, 17)**
- Given a Stakeholder, when they call retry, then 403.

## Non-functional requirements
- **Performance:** job creation adds no more than a few ms to the commit path (event handled after commit by the dispatcher); core writes stay ≤ 500 ms p95 (NFR-2). Worker supports 50 concurrent active incidents with default retry load (NFR-3).
- **Availability:** dispatcher and workers restart safely; no job loss (REQ-2). The framework depends only on the app database, not on integrations.
- **Security:** REQ-12, REQ-17; adapter credentials come from the secret store (NFR-6).
- **Accessibility:** sync-failed indicator uses text + icon, not colour alone; retry button keyboard operable; result announced via live region.
- **Audit:** failures, retries and recoveries are logged to the timeline and attempt history.

## Dependencies
- `incident-lifecycle` – publishes domain events via its transactional outbox; this module's dispatcher is one consumer (idempotent by event id).
- `incident-timeline` – consumes `integration.*` events; `incident-roles`, `action-item` publish further events adapters may subscribe to.
- `slack-integration`, `jira-integration` – implement the adapter contract.
- `access-control` – identity and roles.

## Assumptions / Open questions
- A-1: One shared database-backed job queue is enough at 200 users / 50 incidents; no external broker in v1.
- A-2: Default timeout 10 s, 6 attempts, delays 10 s/1 m/5 m/15 m/1 h with ±20 % jitter; all configurable.
- A-3: Circuit breaker opens after 5 consecutive failures, probes after 60 s.
- A-4: Retry may be done by any Responder or Admin, not only the IC.
- A-5: "Recovered" is logged only when a sync-failed was previously recorded.
- Q-1: Should stale deliveries expire (e.g. a Slack status post retried an hour later) or always be sent? Assumed always sent, flagged in message by adapter if desired.
- Q-2: May Stakeholders see the sync-failed indicator? Assumed visible to Responder/IC/Admin only.
- Q-3: Should Admins be paged/notified outside the app when backlog alerts fire? (No channel defined; Slack itself may be the thing down.)
- Q-4: Are manual cancellations of a failed delivery needed? Assumed Admin-only cancel in the admin view (not required by FR-40).
