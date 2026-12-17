---
module: integration-resilience
doc: plan
status: draft
updated: 2026-12-17
---

# Integration Resilience — Plan

## Approach
Build the framework with a fake adapter first (controllable success/timeout/permanent/slow), prove the guarantees, then expose status/retry in API and UI, then add isolation, observability and hardening. Slack and Jira adapters are built in their own modules against the contract fixed in P1.

## Phases
| Phase | Goal | Exit criteria |
|---|---|---|
| P0 Foundations | Confirm stack decisions and lifecycle outbox availability; job/attempt migrations | Migrations run; outbox consumer hook available |
| P1 Contract + dispatcher | Adapter contract, registry, dispatcher creating idempotent jobs; fake adapter | REQ-2, 9, 14 pass; contract doc published |
| P2 Delivery worker | Claim, timeout, retry/backoff/jitter, classification, ordering, lease recovery | REQ-3, 4, 5, 10 pass; crash-recovery test passes |
| P3 Events + timeline | `integration.*` events, recovery logic, anti-spam | REQ-8 passes with `incident-timeline` stub |
| P4 API + UI | Sync status, retry, admin list/cancel, indicator | REQ-6, 7, 15, 17 pass; a11y checks |
| P5 Isolation + observability | Per-integration pools, circuit breaker, redaction, metrics, alerts, health | REQ-11, 12, 13, 16 pass; outage drill passes |
| P6 Hardening | Load, chaos (kill worker, DB blip), permission matrix | NFR targets met; no Sev1/2 defects |

## Sequencing and dependencies
- Needs `incident-lifecycle` T-20/T-21 (outbox + worker) before P1 integration tests run end to end; use an in-memory event feed until then.
- P1 contract must be frozen before `slack-integration` and `jira-integration` start their adapters.
- P3 needs the `incident-timeline` event schema (can stub); P4 UI needs incident detail page from `incident-visibility` (indicator component can ship standalone).
- `access-control` identity needed for P4; dev stub until ready.

## Risks and mitigations
| Risk | Mitigation |
|---|---|
| Duplicate Slack/Jira side effects on retry | Idempotency key + adapter contract tests (fake provider that replays) |
| Queue growth hides a silent outage | Oldest-pending-age metric and alert in P5 |
| Timeline spam during flapping | Report only on first failure/state change; rate limit repeats |
| Stale messages delivered after long outage | Q-1; adapter may add "delayed" note; decide before P2 |
| Alerting through the failing channel | Q-3; alert via a channel independent of Slack |
| DB contention from polling | `SKIP LOCKED`, indexed claim query, load test in P6 |

## Rollout
Greenfield. Deploy framework with the fake adapter behind a config flag; enable Slack/Jira adapters per environment when their modules land. Configuration (timeouts, attempts, breaker) from environment/config, no code change.

## Definition of done
All Must requirements have passing tests; traceability matrix complete; adapter contract documented with a contract test kit; outage drill passed on staging (Slack and Jira both down, core actions unaffected); no open Sev1/2 defects; reviews in `review.md` resolved.

## Estimate (rough)
P0 1 d, P1 3 d, P2 4 d, P3 2 d, P4 4 d, P5 4 d, P6 3 d ≈ 21 dev-days for one engineer.
