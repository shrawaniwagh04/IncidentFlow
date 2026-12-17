---
module: incident-roles
doc: test
status: draft
updated: 2026-12-17
---

# Incident Roles — Test

## Strategy
- **Unit:** eligibility rules, label validation, IC invariants.
- **Integration:** API + real test DB (transactions, locks, constraints, privileges, outbox).
- **E2E:** handoff and responder management in the browser, per role.
- **Manual:** usability of handoff under stress, mobile, screen reader.
- **Non-functional:** load, a11y scan (axe).
- **Data:** users: Admin, IC-Responder, Responder A/B, Stakeholder, deactivated Responder; incidents: Active, Resolved, Archived.
- **Environments:** CI (ephemeral DB), staging.

## Test cases
| TC | REQ | Scenario | Steps | Expected | Type | Pri |
|---|---|---|---|---|---|---|
| TC-1 | 1 | Initial IC | Declare incident (lifecycle) | `GET /people` shows declarer as IC, no duplicate in responders | Integration | P1 |
| TC-2 | 2,3,9 | IC hands off | IC PUT commander to Responder A with note | 200; A is IC; `isCommander` true for A, false for old IC; role_change row | Integration | P1 |
| TC-3 | 2 | Admin hands off | Admin (not IC) PUT | 200 | Integration | P1 |
| TC-4 | 2,10 | Non-IC Responder hands off | PUT as Responder | 403, IC unchanged | Integration | P1 |
| TC-5 | 2 | Ineligible targets | Target Stakeholder / deactivated / unknown / current IC | 422 each, IC unchanged | Integration | P1 |
| TC-6 | 2 | Previous IC remains | After TC-2 | Old IC listed as responder with no label | Integration | P2 |
| TC-7 | 3,12 | Event on handoff | Handoff | Outbox row `incident.commander_changed` with from/to/note, same transaction | Integration | P1 |
| TC-8 | 4 | Add responder with label | IC POST A `Comms` | 201; shows in people with label | Integration | P1 |
| TC-9 | 4 | Add duplicate | POST A again | 409 | Integration | P1 |
| TC-10 | 4 | Add ineligible / IC | Stakeholder, inactive, current IC | 422 | Integration | P1 |
| TC-11 | 4,6 | Label too long / HTML | label 41 chars; `<script>` | 400; HTML stored inert, escaped on output | Integration | P1 |
| TC-12 | 5 | Remove responder | DELETE A | 204; gone from list; history retained | Integration | P1 |
| TC-13 | 5 | Remove IC via responder route | DELETE IC | 422 "hand off first" | Integration | P1 |
| TC-14 | 5 | Re-add removed responder | DELETE then POST | 201; unique index allows | Integration | P2 |
| TC-15 | 6 | Change and clear label | PATCH label, then null | 200; reflected | Integration | P2 |
| TC-16 | 7 | People summary shape | GET as Stakeholder | IC first, responders with labels, `active` flags | Integration | P1 |
| TC-17 | 8 | Inactive IC flagged | Deactivate IC in directory | GET shows `active:false` | Integration | P1 |
| TC-18 | 8 | Admin reassigns inactive IC | Admin PUT | 200; non-admin Responder gets 403 | Integration | P1 |
| TC-19 | 8 | No auto-reassign | Deactivate IC, wait | IC unchanged | Integration | P2 |
| TC-20 | 1 | Never zero/two ICs on failure | Force failure after update (before commit) | Rolled back; one IC; no event | Integration | P1 |
| TC-21 | 1,9 | Sole writer | Static check/test for `commander_id` writes | Only declare insert and `changeCommander` | Unit | P2 |
| TC-22 | 13 | Handoff race | Two clients PUT with same expected IC | One 200, one 409 with current IC | Integration | P1 |
| TC-23 | 13 | Stale expected IC | PUT with outdated `expectedCommanderId` | 409 | Integration | P1 |
| TC-24 | 13 | No lifecycle version bump | Handoff then lifecycle PATCH with previous version | PATCH not rejected by handoff | Integration | P2 |
| TC-25 | 14 | Archived incident | All role writes | 422; reads work | Integration | P1 |
| TC-26 | 14 | Resolved incident | Handoff and add responder | 200 | Integration | P2 |
| TC-27 | 10 | Permission matrix | Every route × every role | Matches design matrix; unauthenticated 401 | Integration | P1 |
| TC-28 | 11 | Attribution and immutability | Each write; UPDATE/DELETE on `role_change` | actor on every row; DB denies mutation | Integration | P1 |
| TC-29 | 12 | Consumer outage | Timeline/Slack consumer down; do handoff | 200; event delivered after recovery, idempotent | Integration | P1 |
| TC-30 | 12 | Events for add/remove/label | Perform each | Matching events | Integration | P2 |
| TC-31 | 15 | Latency | 50 incidents, mixed writes | p95 ≤ 500 ms | Load | P2 |
| TC-32 | 2,3 | Handoff usability and E2E | IC completes handoff via dialog | Dialog shows from → to; success visible; conflict message on race | E2E | P1 |
| TC-33 | 7 | Accessibility | axe, keyboard, screen reader, 375 px | IC badge not colour-only; dialog focus trap; no AA violations | Manual/Auto | P2 |
| TC-34 | 8 | Banner UI | Inactive IC as Admin and as Responder | Banner for all; "Reassign now" only for Admin | E2E | P2 |

## Traceability matrix
| REQ | Test cases | Tasks |
|---|---|---|
| REQ-1 | TC-1,20,21 | T-11, T-20, T-21 |
| REQ-2 | TC-2,3,4,5,32 | T-11, T-13, T-15 |
| REQ-3 | TC-2,7,32 | T-11, T-12, T-15 |
| REQ-4 | TC-8,9,10,11,14 | T-1, T-5, T-8, T-10 |
| REQ-5 | TC-12,13,14 | T-6, T-8, T-10 |
| REQ-6 | TC-11,15 | T-7, T-8, T-10 |
| REQ-7 | TC-1,16,33 | T-4, T-9, T-23 |
| REQ-8 | TC-17,18,19,34 | T-3, T-16, T-17 |
| REQ-9 | TC-2,21 | T-14, T-21 |
| REQ-10 | TC-4,27 | T-8, T-19 |
| REQ-11 | TC-28 | T-2, T-4, T-24 |
| REQ-12 | TC-7,29,30 | T-12, T-25 |
| REQ-13 | TC-22,23,24 | T-11, T-13, T-20 |
| REQ-14 | TC-25,26 | T-18 |
| REQ-15 | TC-31 | T-22, T-24 |

## Exit criteria
All P1 cases pass; ≥ 90% of P2 pass with waivers in writing; ≥ 85% line coverage on roles service; TC-20, TC-22 and TC-27 green; no open Sev1/Sev2 defects; consumer-outage drill (TC-29) passed on staging.
