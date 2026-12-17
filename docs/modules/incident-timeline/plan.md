---
module: incident-timeline
doc: plan
status: draft
updated: 2026-12-17
---

# Incident Timeline — Plan

## Approach
Build the store and consumer first (so lifecycle events immediately produce entries), then the manual writes, then status updates, then export and hardening. UI follows each API slice. Reuses the project stack and test harness chosen in `incident-lifecycle` P0.

## Phases
| Phase | Goal | Exit criteria |
|---|---|---|
| P1 Store and consumer | Tables, immutability, consumer with idempotency, lifecycle event templates | REQ-1, 2 (lifecycle events), 3, 11, 12 tests pass |
| P2 Manual notes and corrections | Notes, backdating, corrections, read API with `since` | REQ-4, 5, 14, 15 pass |
| P3 Status updates | Update store, endpoints, outbox event, permissions | REQ-6, 7, 8, 10 pass; Slack-down drill passes |
| P4 Export | Markdown exporter with escaping | REQ-9 pass; golden-file tests green |
| P5 UI and hardening | Timeline and updates UI, a11y, perf, metrics | REQ-13 pass; WCAG checks clean; reviews resolved |

## Sequencing and dependencies
- Blocked by `incident-lifecycle` P4 (outbox + event schema, T-20/T-21/T-23) for real events; develop P1 against a fake event feed meanwhile.
- Blocked by `access-control` for identity (dev stub allowed).
- Producers from `incident-roles`, `action-item`, integrations plug in later via the same consumer; their templates are added as those modules land (non-blocking, A-5).
- `slack-integration` depends on `incident.status_update_posted` from P3.
- `incident-visibility` embeds the timeline/updates UI components from P5.

## Risks and mitigations
| Risk | Mitigation |
|---|---|
| Event schema drift between modules | Shared event contract doc and contract tests in P1 |
| Out-of-order or duplicate delivery | Unique `source_event_id`, ordering by `occurred_at, seq`, replay tests |
| Large incidents slow the page | Pagination, index, 2 000-entry load test |
| Leak of internal notes to Stakeholders | Separate tables, permission-matrix tests, exploratory test |
| Markdown/HTML injection in export | Escaping with golden tests, XSS cases |

## Rollout
Greenfield, no migration. Deploy per phase to staging. Consumer starts with the earliest lifecycle events; replaying the outbox backfills entries safely (idempotent).

## Definition of done
All Must requirements pass tests; traceability complete; no open Sev1/2 defects; permission matrix green; outage drill (Slack down) passed; export verified on a realistic incident; review findings resolved.

## Estimate (rough)
P1 3 d, P2 3 d, P3 2 d, P4 2 d, P5 3 d ≈ 13 dev-days for one engineer.
