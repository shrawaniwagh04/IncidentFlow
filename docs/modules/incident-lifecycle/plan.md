---
module: incident-lifecycle
doc: plan
status: draft
updated: 2026-12-17
---

# Incident Lifecycle — Plan

## Approach
Build bottom-up in thin vertical slices: reference data (severity, services) first, then declare, then changes, then audit/events hardening. The UI follows each API slice. Tech stack is still undecided, so Phase 0 fixes it (or confirms the project's choice) before any code.

## Phases
| Phase | Goal | Exit criteria |
|---|---|---|
| P0 Foundations | Stack, repo layout, DB migrations tooling, authz guard stub, test harness | Hello-world endpoint + migration + test run in CI |
| P1 Reference data | Severity definitions and service catalog (API + admin UI) | REQ-3, 4 tests pass; seed SEV1–4 |
| P2 Declare | Declare API + form, ID allocation | REQ-1, 2, 5 pass; declare ≤ 30 s on one screen in usability check |
| P3 Change & resolve | Severity, status, resolve/reopen, edit, version conflicts | REQ-6–9, 16 pass |
| P4 Audit, events, archive | Append-only audit, outbox + worker, archive | REQ-10, 12, 13 pass; outage drill (consumer down) passes |
| P5 Hardening | Authz matrix tests, perf, a11y, logging | REQ-11, 14, 15 pass; WCAG checks clean |

## Sequencing and dependencies
- P0 blocks all. P1 blocks P2 (services, severities needed). P2 blocks P3. P4's audit table is created in P2 migration but enforced/exercised in P4; outbox needed before `incident-timeline` can consume events.
- External: `access-control` must supply identity + role (stub with a fake user header in dev until ready). `incident-timeline` / Slack / Jira only consume events; they do not block this module.
- Q-1 (declarer picks a different IC) and A-2 (≥1 service) were decided 2026-12-17.

## Risks and mitigations
| Risk | Mitigation |
|---|---|
| Stack undecided delays start | Decide in P0, time-box 1 day |
| `access-control` not ready | Dev stub behind an interface; swap later |
| Outbox backlog hides failed delivery | Backlog-age metric + alert (P4) |
| Concurrent IC/Admin edits confuse users | 409 with current values and clear UI message (P3) |
| IC ownership split with `incident-roles` | `isCommander` contract fixed now; roles module takes over writes later |

## Rollout
Greenfield: no migration of existing data. Feature-flag not required; deploy per phase to a staging environment. Seed data: 4 severities, initial service list from the org.

## Definition of done
All Must requirements have passing tests; traceability matrix complete; no open Sev1/2 defects; permission matrix verified; a11y check passed; docs (API reference) updated; reviews in `review.md` resolved.

## Estimate (rough)
P0 1–2 d, P1 3 d, P2 3 d, P3 4 d, P4 3 d, P5 2 d ≈ 16–17 dev-days for one engineer.
