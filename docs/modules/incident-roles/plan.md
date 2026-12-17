---
module: incident-roles
doc: plan
status: draft
updated: 2026-12-17
---

# Incident Roles — Plan

## Approach
Small module layered on `incident-lifecycle`. Build read first, then responder writes, then the riskiest piece (handoff with invariants), then inactive-IC handling and hardening. UI follows each API slice.

## Phases
| Phase | Goal | Exit criteria |
|---|---|---|
| P1 Data and read | `incident_responder`, `role_change` migrations; `GET /people` | REQ-7, 11 (schema) tests pass |
| P2 Responders | Add, remove, label (API + UI) | REQ-4, 5, 6, 10 pass |
| P3 Handoff | Compare-and-set handoff, events, dialog | REQ-1, 2, 3, 9, 13 pass; race test green |
| P4 Inactive IC and archive rules | Banner, Admin reassign path, archived rejection | REQ-8, 14 pass |
| P5 Hardening | Permission matrix, perf, a11y, events contract | REQ-10, 12, 15 pass; consumer-outage drill passes |

## Sequencing and dependencies
- Blocked by lifecycle: T-3 (guard), T-9 (incident table with `commander_id`), T-20/T-21 (outbox, worker). P1 can start once T-9 lands; P3 needs outbox.
- Blocked by `access-control`: user directory with role and active flag; stub in dev.
- Unblocks: timeline (FR-22 events), Slack channel invites (FR-33), visibility (FR-16 panel).

## Risks and mitigations
| Risk | Mitigation |
|---|---|
| Two writers to `commander_id` (declare and handoff) | Declare writes only at insert; handoff is the sole later writer, tested in TC-21 |
| Directory unavailable breaks writes | Eligibility reads local mirror/cached directory; fail closed with 503 for writes, reads degrade to names unavailable |
| Handoff to wrong person under stress | Confirm dialog states from → to |
| Incident left with inactive IC unnoticed | Banner + gauge metric + Admin path (Q-2 may add alerting) |

## Rollout
Greenfield, no data migration. Backfill: for incidents declared before this module, `incident_responder` is empty, which is valid. Deploy with lifecycle P4 or later.

## Definition of done
All Must tests pass; traceability complete; permission matrix verified; handoff race and rollback tests green; a11y check done; no open Sev1/2; review.md items resolved; event schema documented for consumers.

## Estimate (rough)
P1 1.5 d, P2 3 d, P3 3 d, P4 1.5 d, P5 2 d ≈ 11 dev-days.
