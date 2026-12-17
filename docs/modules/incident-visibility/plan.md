---
module: incident-visibility
doc: plan
status: draft
updated: 2026-12-17
---

# Incident Visibility — Plan

## Approach
Read-only module built after `incident-lifecycle` data exists. Deliver the dashboard first (highest value during an outage), then list/search, then the detail page with section stubs that light up as `incident-roles`, `incident-timeline` and `action-item` ship, and finally live refresh and hardening. UI and accessibility are built in each phase, not at the end.

## Phases
| Phase | Goal | Exit criteria |
|---|---|---|
| P0 Foundations | Shared UI kit pieces (badges, relative time, live region, skeleton/empty/error), API client with ETag support, test data seeder (200 incidents) | Components documented and a11y-tested in isolation |
| P1 Dashboard | `GET /dashboard`, indexes, dashboard UI (desktop table, mobile cards) | REQ-1, 2, 13 (dashboard) pass |
| P2 List and search | `GET /incidents`, filters, search, sort, pagination, URL state, chips, mobile filter panel | REQ-3–6, 16 pass |
| P3 Detail page | Layout, header, summary, section components with per-section errors, stubs for people/timeline/updates/actions | REQ-7, 8 pass against stub APIs, then real APIs as modules land |
| P4 Live refresh | Refresh controller, `/version`, ETags, visibility pause, backoff, indicators, "N new" button, announcements | REQ-9, 10 pass; change appears ≤ 15 s |
| P5 Hardening | Load/perf, a11y audit with assistive tech, responsive pass, observability, docs | REQ-11–15 pass; p95 ≤ 2 s at 200 users/50 active |

## Sequencing and dependencies
- Needs `incident-lifecycle` P2 (incident, severity, service tables and `GET /incidents/{id}`) before P1; needs its `updated_at` and archive columns.
- `access-control`: dev identity stub until ready.
- Detail sections depend on `incident-roles`, `incident-timeline`, `action-item` read APIs; P3 uses contract stubs so it does not block. Contracts (paths, ETag/cursor support, ≤ 500 ms) must be agreed with those module designs before P4.
- Q-1 (stakeholder visibility of internal timeline) should be settled before P3 exit.

## Risks and mitigations
| Risk | Mitigation |
|---|---|
| Polling load grows with users | ETag/304, jitter, pause when hidden; metric on 304 ratio; SSE path in ADR-1 |
| Other modules' read APIs are slow or lack cursors | Specify requirement in their designs; per-section isolation (REQ-8) limits blast radius |
| Live refresh disrupts typing/focus | Dedicated tests (TC-23–26); never re-mount form regions |
| Search is slow at scale | Trigram/FTS index; measure in P5; keep externalisation as later option |
| Accessibility regressions on dense tables | a11y checks in CI plus manual screen reader pass in P5 |
| Dashboard reorder under cursor causes misclicks | "Apply new order" pattern when focus/pointer inside list |

## Rollout
Greenfield, no migration besides index additions. Ship per phase to staging. No feature flag; detail page sections hidden behind "not yet available" until owner module APIs exist.

## Definition of done
All Must requirements have passing tests; traceability matrix complete; p95 targets met in load test; WCAG 2.1 AA checks clean (automated + manual); works at 375 px; no open Sev1/2; reviews in `review.md` resolved; `ui-review` and `ux-review` re-run on the built UI.

## Estimate (rough)
P0 2 d, P1 3 d, P2 4 d, P3 4 d, P4 4 d, P5 3 d ≈ 20 dev-days for one engineer.
