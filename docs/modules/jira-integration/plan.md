---
module: jira-integration
doc: plan
status: draft
updated: 2026-12-17
---

# Jira Integration — Plan

## Approach
Deliver in vertical slices against a **Jira client with a fake/recorded Jira** first (so most work needs no real tenant), then verify against a Jira Cloud sandbox project. Config → push → sync, with the resilience hook-up last-but-one so the handler contract is stable.

## Phases
| Phase | Goal | Exit criteria |
|---|---|---|
| P0 Contracts | Agree `action-item` and `integration-resilience` interfaces; Jira sandbox + service account | Interfaces documented and stubbed; sandbox token available (A1) |
| P1 Config | Connection, secret handling, test, project/issue type, audit, admin UI | REQ-1–4, 14, 15 pass; token never exposed in any response/log |
| P2 Mapping | Priority, field and status mapping with defaults and validation | REQ-4, 5, 11 pass |
| P3 Push | Push endpoint, worker, idempotency, link stored, UI push control | REQ-6–8, 12, 16 pass against sandbox |
| P4 Sync back | Poller, batched JQL, status apply, Won't do mapping | REQ-9–11, 17 pass; lag ≤ 5 min p95 |
| P5 Hardening | Resilience hookup, metrics/alerts, security and a11y checks, docs | REQ-13, 18 pass; Jira-outage drill passes |

## Sequencing and dependencies
- P0 blocks all. P1 → P2 → P3 → P4. P5 needs `integration-resilience` runner (stub in P3/P4 until available).
- Blocked on `action-item` exposing external-link and external-status interface; `access-control` identity (stub allowed).
- Open questions that can change scope: Q-1 (OAuth), Q-2 (webhook), Q-6 (mandatory custom fields) — resolve before P2.

## Risks and mitigations
| Risk | Mitigation |
|---|---|
| Jira project has required custom fields | `fixed_fields` mapping; validate against Jira create-meta on save |
| Duplicate issues on retry | Label lookup + unique `jira_push` row (TC covers) |
| Token leakage in logs/errors | Central redaction in client; log tests assert no token |
| Rate limiting at scale | Batched JQL, `Retry-After`; load is small (≤ 200 users) |
| Polling lag too high | 60 s interval, lag metric + alert; webhook later |
| Service-account actions attributed to one Jira user | Include Incident Flow user name in issue description |

## Rollout
Greenfield. Ship disabled by default (`enabled=false`); Admin configures in staging against a sandbox project, then production. Feature flag = the `enabled` setting. Rollback: disable; existing links remain visible, polling stops.

## Definition of done
All Must requirements have passing tests; traceability complete; no open Sev1/2; secret handling verified (no token in API, logs, DB plaintext, audit); sandbox end-to-end run recorded; review.md items resolved.

## Estimate (rough)
P0 1 d, P1 3 d, P2 2 d, P3 3 d, P4 3 d, P5 2 d ≈ 14 dev-days.
