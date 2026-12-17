---
module: integration-resilience
doc: tasks
status: draft
updated: 2026-12-17
---

# Integration Resilience — Tasks

Format: `T-n title (REQs) [size] [depends]`. Paths indicative until the stack is fixed (see `incident-lifecycle` T-1).

## P0 Foundations
- [ ] T-1 Add migrations: `integration_delivery`, `delivery_attempt`, `integration_breaker`, indexes, no-DELETE grants (REQ-2, 9, 16) [M]
- [ ] T-2 Add config module: timeouts, attempts, backoff schedule, jitter, breaker thresholds, concurrency (REQ-3, 4, 11) [S]
- [ ] T-3 Add in-memory event feed for dev/test until lifecycle outbox lands (REQ-2) [S]

## P1 Contract + dispatcher
- [ ] T-4 Define `IntegrationAdapter`, `Delivery`, `DeliveryResult` types and registry (REQ-14) [S]
- [ ] T-5 Dispatcher as outbox consumer: subscribe, build deliveries, insert idempotently (REQ-2, 9) [M] [depends: T-1, T-4]
- [ ] T-6 Build fake adapter (success/retryable/permanent/slow/crash modes) and contract test kit (REQ-14) [M] [depends: T-4]
- [ ] T-7 Write adapter contract doc for slack/jira authors (REQ-14) [S] [depends: T-6]

## P2 Delivery worker
- [ ] T-8 Claim query with `SKIP LOCKED`, per-`ordering_key` rule, lease expiry re-claim (REQ-2, 10) [M] [depends: T-5]
- [ ] T-9 Call wrapper: deadline/timeout, exception → retryable, result validation (REQ-3) [S] [depends: T-8]
- [ ] T-10 Backoff + jitter + `Retry-After`, attempt counting, exhaustion → `sync_failed` (REQ-4, 5) [M] [depends: T-9]
- [ ] T-11 Permanent-error handling and default code classification (REQ-4, 5) [S] [depends: T-10]
- [ ] T-12 Attempt history writes with trigger and duration (REQ-16) [S] [depends: T-9]
- [ ] T-13 Idempotency key enforcement and duplicate-event handling (REQ-9) [S] [depends: T-5]

## P3 Events + timeline
- [ ] T-14 Publish `integration.delivered/sync_failed/retry_requested/recovered` via outbox with actor (REQ-8) [M] [depends: T-10]
- [ ] T-15 `failure_reported` logic: recovered only after a reported failure; flap suppression (REQ-8) [S] [depends: T-14]
- [ ] T-16 Document event schema for `incident-timeline` (REQ-8) [S] [depends: T-14]

## P4 API + UI
- [ ] T-17 API: `GET /incidents/{id}/integration-status` with role filter (REQ-6, 17) [S] [depends: T-10]
- [ ] T-18 API: `POST /integration-deliveries/{id}/retry` with state check and attribution (REQ-7, 17) [S] [depends: T-14]
- [ ] T-19 API: admin list, cancel, health endpoints (REQ-15, 17) [M] [depends: T-17]
- [ ] T-20 UI: "sync failed" indicator component (text+icon, integration, time, reason, Retry) (REQ-6, 7) [M] [depends: T-17, T-18]
- [ ] T-21 UI: admin failed-deliveries page with filters and retry/cancel (REQ-15) [M] [depends: T-19]

## P5 Isolation + observability
- [ ] T-22 Per-integration worker pools and concurrency limits (REQ-11) [M] [depends: T-8]
- [ ] T-23 Circuit breaker (open, half-open probe, deferral without burning attempts) (REQ-11) [M] [depends: T-22]
- [ ] T-24 Secret redactor for errors, logs and payload checks (REQ-12) [S] [depends: T-9]
- [ ] T-25 Structured logs and metrics (depth, oldest age, attempts, failures, breaker) (REQ-13) [M] [depends: T-10]
- [ ] T-26 Alerts (oldest age, breaker open, failure rate) and health endpoint worker heartbeat (REQ-13) [S] [depends: T-25]

## P6 Hardening
- [ ] T-27 Permission-matrix test suite across routes (REQ-17) [S] [depends: T-19]
- [ ] T-28 Chaos tests: kill worker mid-call, DB blip, duplicate event, both integrations down (REQ-2, 9, 11) [M] [depends: T-23]
- [ ] T-29 Load test: 50 active incidents with 20 % failing deliveries; core p95 ≤ 500 ms (REQ-1, 11) [M] [depends: T-23]
- [ ] T-30 Accessibility pass on indicator and admin page (REQ-6, 15) [S] [depends: T-21]
- [ ] T-31 Module README and runbook (outage drill, tuning, alert response) (REQ-13) [S] [depends: T-26]
