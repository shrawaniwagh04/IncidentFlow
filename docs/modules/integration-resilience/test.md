---
module: integration-resilience
doc: test
status: draft
updated: 2026-12-17
---

# Integration Resilience — Test

## Strategy
- **Unit:** backoff/jitter math, classification, state machine, redactor, breaker logic.
- **Integration:** real test DB + fake adapter (modes: success, retryable, permanent, slow, crash, rate-limited, replay) with a controllable clock.
- **Contract:** adapter contract test kit run against fake, then Slack and Jira adapters in their own modules.
- **E2E:** UI indicator and retry in the browser with a failing fake adapter.
- **Chaos/load:** kill worker mid-call, DB blip, 50 incidents with failing deliveries.
- **Data:** users Admin, Responder, Stakeholder; two adapters (`fake-a`, `fake-b`).
- **Environments:** CI, staging.

## Test cases
| TC | REQ | Scenario | Steps | Expected | Type | Pri |
|---|---|---|---|---|---|---|
| TC-1 | 1 | Core write with integration down | fake-a always fails; change status | Core 200 ≤ 500 ms; no external call in request thread | Integration | P1 |
| TC-2 | 1 | Core write with integration hanging | fake-a never responds | Core unaffected | Integration | P1 |
| TC-3 | 2 | Job created per subscribed event | Emit event | One job per adapter that subscribes; none for others | Integration | P1 |
| TC-4 | 2 | Restart safety | Create jobs, restart worker | Jobs still processed | Integration | P1 |
| TC-5 | 3 | Timeout | Adapter exceeds `timeoutMs` | Attempt recorded `TIMEOUT`, retryable | Integration | P1 |
| TC-6 | 4 | Backoff schedule | Always retryable; advance clock | Attempts at ~10 s, 1 m, 5 m, 15 m, 1 h (±20 %) | Integration | P1 |
| TC-7 | 4 | Retry-After honoured | Return `retryAfterMs` larger than schedule | Next attempt not earlier than hint | Integration | P2 |
| TC-8 | 4,5 | Attempts exhausted | Fail 6 times | State `sync_failed`, attempts = 6 | Integration | P1 |
| TC-9 | 4,5 | Permanent error | Return permanent on first try | `sync_failed` immediately, no retries | Integration | P1 |
| TC-10 | 4 | Success after transient failures | Fail 2, then succeed | State `succeeded`, 3 attempt rows | Integration | P1 |
| TC-11 | 5 | Failed state is sticky | Wait after `sync_failed` | No further automatic attempts | Integration | P2 |
| TC-12 | 6 | Indicator shown | Open incident with `sync_failed` job | Indicator with integration, time, short reason | E2E | P1 |
| TC-13 | 6 | Indicator clears on success | Retry succeeds | Indicator gone | E2E | P1 |
| TC-14 | 6,12 | No secrets in UI/API | Adapter error contains token string | Response and UI show redacted text | Integration | P1 |
| TC-15 | 7 | Manual retry success | Responder POST retry; adapter now OK | 202, job `succeeded`, attempts reset then 1 | Integration | P1 |
| TC-16 | 7 | Retry on non-failed job | Retry a `pending` job | 409 | Integration | P2 |
| TC-17 | 7 | Double-click retry | Two concurrent retries | One run; second 409 or no-op | Integration | P1 |
| TC-18 | 7,17 | Stakeholder retries | POST as Stakeholder | 403 | Integration | P1 |
| TC-19 | 8 | Sync-failed timeline event | Exhaust attempts | One `integration.sync_failed` event, actor system | Integration | P1 |
| TC-20 | 8 | Retry event attribution | Manual retry | `retry_requested` with user id, then `recovered` | Integration | P1 |
| TC-21 | 8 | Recovered only after reported failure | Fail twice then succeed automatically | No sync_failed or recovered event | Integration | P2 |
| TC-22 | 8 | Flap suppression | Retry fails repeatedly within 1 min with same error | No duplicate failure events | Integration | P2 |
| TC-23 | 9 | Duplicate event | Deliver the same event twice | One job (unique key) | Integration | P1 |
| TC-24 | 9 | Crash mid-delivery | Kill worker after adapter call, before commit | Lease expires, re-run with same key; fake provider records one effect | Chaos | P1 |
| TC-25 | 10 | Ordering | Two events same incident; first retries | Second waits for first; order preserved | Integration | P2 |
| TC-26 | 11 | Isolation | fake-a times out always; fake-b normal | fake-b latency unaffected | Integration | P1 |
| TC-27 | 11 | Breaker opens and defers | 5 consecutive failures | Breaker open; new jobs deferred, attempts not consumed | Integration | P2 |
| TC-28 | 11 | Breaker recovery | Provider recovers | Probe succeeds, queue drains in order | Integration | P2 |
| TC-29 | 12 | Logs and payloads clean | Run all scenarios with canary secret | Canary absent from DB, logs, API | Integration | P1 |
| TC-30 | 13 | Metrics | Create backlog | Depth, oldest age, failure rate, breaker exposed | Integration | P2 |
| TC-31 | 13 | Alerts | Hold backlog over threshold; open breaker | Alert fires | Integration | P2 |
| TC-32 | 13 | Health | Integration fully down | Health endpoint still healthy; stops if worker heartbeat lost | Integration | P1 |
| TC-33 | 14 | Contract kit | Run kit on fake adapter and a malformed adapter | Fake passes; malformed rejected at register | Contract | P1 |
| TC-34 | 14 | New adapter no core change | Register `fake-b` only | Works with no framework change | Integration | P2 |
| TC-35 | 15 | Admin list/filter/cancel | Filter by integration/state/incident | Correct pages; cancel → `cancelled` | Integration | P2 |
| TC-36 | 16 | Attempt history | Run scenario | Each attempt row has time, duration, outcome, trigger; delete denied | Integration | P2 |
| TC-37 | 17 | Permission matrix | Every route × role | Matches design table | Integration | P1 |
| TC-38 | 6,15 | Accessibility | axe, keyboard, screen reader, 375 px | No AA violations; status not colour only; retry result announced | Manual/Auto | P2 |
| TC-39 | 1,11 | Load | 50 incidents, 20 % deliveries failing | Core p95 ≤ 500 ms; backlog drains | Load | P2 |

## Traceability matrix
| REQ | Test cases | Tasks |
|---|---|---|
| REQ-1 | TC-1,2,39 | T-5, T-9, T-29 |
| REQ-2 | TC-3,4,24 | T-1, T-3, T-5, T-8, T-28 |
| REQ-3 | TC-5 | T-2, T-9 |
| REQ-4 | TC-6,7,8,9,10 | T-2, T-10, T-11 |
| REQ-5 | TC-8,9,11 | T-10, T-11 |
| REQ-6 | TC-12,13,14,38 | T-17, T-20, T-30 |
| REQ-7 | TC-15,16,17,18 | T-18, T-20 |
| REQ-8 | TC-19,20,21,22 | T-14, T-15, T-16 |
| REQ-9 | TC-23,24 | T-1, T-5, T-13, T-28 |
| REQ-10 | TC-25 | T-8 |
| REQ-11 | TC-26,27,28,39 | T-2, T-22, T-23, T-28, T-29 |
| REQ-12 | TC-14,29 | T-24 |
| REQ-13 | TC-30,31,32 | T-25, T-26, T-31 |
| REQ-14 | TC-33,34 | T-4, T-6, T-7 |
| REQ-15 | TC-35,38 | T-19, T-21, T-30 |
| REQ-16 | TC-36 | T-1, T-12 |
| REQ-17 | TC-18,37 | T-17, T-18, T-19, T-27 |

## Exit criteria
100% of P1 cases pass; ≥ 90% of P2 pass with remaining waived in writing; ≥ 85% line coverage on dispatcher, worker, backoff and breaker code; contract kit passes for every shipped adapter; outage drill (both integrations down, core actions unaffected, sync-failed shown, retry recovers) passed on staging; no open Sev1/2 defects.
