---
module: action-item
doc: plan
status: draft
updated: 2026-12-17
---

# Action Item — Plan

## Approach
Vertical slices on top of `incident-lifecycle`: data and create/read first, then edit/status, then the cross-incident views, then audit/events/Jira hook, then hardening. Stack and shared infrastructure (migrations, authz guard, outbox) come from `incident-lifecycle` P0/P4; this plan does not redo them.

## Phases
| Phase | Goal | Exit criteria |
|---|---|---|
| P1 Data and create | Table, create and list per incident | REQ-1, 4, 5, 13, 15 tests pass |
| P2 Edit and status | Edit, status rules, Won't do reason, optimistic lock | REQ-2, 3, 14 pass |
| P3 Cross-incident views | "My items" and overdue, pagination, UI | REQ-6, 7, 16 pass on seeded 5 000 items |
| P4 Audit, events, Jira hook | Append-only change log, outbox events, sync fields and internal interface | REQ-8, 9, 11, 12 pass; consumer-outage drill passes |
| P5 Hardening | Permission matrix, perf, a11y, metrics | REQ-10, 16 pass; WCAG checks clean |

## Sequencing and dependencies
- Blocked by `incident-lifecycle`: incident table (its T-9), authz guard (T-3), outbox (T-20/T-21). Can start P1 once the incident table exists; P4 needs the outbox.
- `incident-timeline` consumes events but does not block this module.
- `jira-integration` is blocked by this module's P4 (internal interface); this module is not blocked by it.
- Decide before P1: Q-3 (due date required) and A-1 (every item belongs to an incident).

## Risks and mitigations
| Risk | Mitigation |
|---|---|
| Slow "my items"/overdue as data grows | Composite indexes (T-14), pagination, load test (T-23) |
| Jira sync fields changed in ways the integration module needs | Freeze interface in T-19 and review with `jira-integration` |
| Owner deactivated leaves orphaned items | Flag "owner inactive" (Q-2), Admin filter; revisit with `access-control` |
| Overdue confusion across time zones | UTC rule documented (A-4), shown in UI help text |

## Rollout
Greenfield, no data migration. Deploy per phase to staging; no feature flag needed. The Jira fields ship dormant (`sync_state = none`).

## Definition of done
All Must requirements have passing tests; traceability complete; no open Sev1/2 defects; permission matrix green; a11y check passed; event schema and internal interface documented; `review.md` findings resolved.

## Estimate (rough)
P1 2 d, P2 3 d, P3 3 d, P4 3 d, P5 2 d ≈ 13 dev-days for one engineer.
