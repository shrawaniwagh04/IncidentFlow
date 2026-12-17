---
module: incident-lifecycle
doc: test
status: draft
updated: 2026-12-17
---

# Incident Lifecycle — Test

## Strategy
- **Unit:** state rules, validation, authz guard, ID formatting.
- **Integration:** API + real test DB (transactions, constraints, outbox, privileges).
- **E2E:** declare → change → resolve → reopen → archive in the browser; role-based UI.
- **Manual/usability:** declare ≤ 30 s on one screen; mobile; screen-reader pass.
- **Non-functional:** load (k6 or equivalent), a11y scan (axe) + manual.
- **Data:** 4 severities, 5 services (1 inactive), users: Admin, IC-Responder, other Responder, Stakeholder.
- **Environments:** CI (ephemeral DB), staging.

## Test cases
| TC | REQ | Scenario | Steps | Expected | Type | Pri |
|---|---|---|---|---|---|---|
| TC-1 | 1,2,5 | Declare happy path | Responder POSTs valid payload with a different active user as `commanderId` | 201, `INC-n`, status Investigating, chosen `commanderId` (not the caller) is IC | Integration | P1 |
| TC-2 | 1 | Missing title / over-length title | POST invalid | 400 with field errors, nothing stored | Integration | P1 |
| TC-3 | 1,5 | No service selected | POST with `serviceIds: []` | 400/422, nothing stored | Integration | P1 |
| TC-4 | 5 | Inactive or unknown service | POST with deactivated service | 422 | Integration | P1 |
| TC-5 | 1,11 | Stakeholder declares | POST as Stakeholder | 403 | Integration | P1 |
| TC-6 | 2 | IDs unique under concurrency | 20 parallel declares | 20 distinct IDs, no gaps required, none reused | Integration | P1 |
| TC-7 | 3 | Admin edits severity description | PUT SEV1 text | 200; GET shows new text; audit row | Integration | P2 |
| TC-8 | 3,11 | Non-admin edits severity; key edit attempt | PUT as Responder / change key | 403 / key unchanged | Integration | P2 |
| TC-9 | 4 | Create service, duplicate name (case-insens.) | POST twice | 201 then 409 | Integration | P2 |
| TC-10 | 4,5 | Deactivate service in use | PATCH active=false | Old incidents still show it; new selection blocked | Integration | P2 |
| TC-11 | 6 | Forward and backward transitions | IC moves Investigating→Identified→Mitigating→Identified | All 200 | Integration | P1 |
| TC-12 | 6 | Same-status request | Set status to current | 422 no change | Unit | P2 |
| TC-13 | 7 | IC changes severity with reason | POST severity | 200; change row has actor, UTC time, before/after, reason | Integration | P1 |
| TC-14 | 7,11 | Non-IC Responder changes status/severity | POST | 403, no change row | Integration | P1 |
| TC-15 | 7,11 | Admin (not IC) changes status | POST | 200 | Integration | P1 |
| TC-16 | 8 | Resolve without summary / blank summary / >2000 chars | POST status Resolved | 422/400; status unchanged | Integration | P1 |
| TC-17 | 8 | Resolve with summary | POST | 200; `resolved_at` set | Integration | P1 |
| TC-18 | 6,8 | Reopen to Monitoring | POST status Monitoring from Resolved | 200; old summary in history; `resolved_at` cleared | Integration | P1 |
| TC-19 | 9 | Edit title/description/services | PATCH | 200; edit row has before/after | Integration | P1 |
| TC-20 | 9,5 | Remove last service | PATCH `serviceIds: []` | 422 | Integration | P2 |
| TC-21 | 9,11 | Responder/Stakeholder edits | PATCH | 403 | Integration | P1 |
| TC-22 | 16 | Stale version write | Two clients PATCH with same version | First 200, second 409 with current state | Integration | P1 |
| TC-23 | 10 | Attribution | Perform each write type | Every change row has the actor id | Integration | P1 |
| TC-24 | 10 | Audit immutability | Attempt UPDATE/DELETE on `incident_change` via app role | Denied by DB | Integration | P1 |
| TC-25 | 11 | Unauthenticated call on every route | Call without session | 401 | Integration | P1 |
| TC-26 | 11 | Full permission matrix | Run each route × each role | Matches design matrix | Integration | P1 |
| TC-27 | 12 | No delete route; DB delete | Try DELETE / SQL delete | 404/405; DB denies | Integration | P1 |
| TC-28 | 12 | Archive/unarchive | Admin archives Resolved; archive Active | 200 / 422; non-admin 403 | Integration | P2 |
| TC-29 | 13 | Event emitted per change | Perform each change | Matching outbox row in same transaction | Integration | P1 |
| TC-30 | 13 | Consumer outage | Make consumer fail; change status | 200; event retried with backoff, delivered after recovery | Integration | P1 |
| TC-31 | 13 | Rollback consistency | Force failure after change insert | No incident change and no outbox row | Integration | P2 |
| TC-32 | 13 | Per-incident ordering and idempotent redelivery | Replay events | Order preserved; duplicate handled by event id | Integration | P2 |
| TC-33 | 14 | UTC storage and display | Set client TZ = IST | API returns UTC ISO; UI shows local time | E2E | P2 |
| TC-34 | 15 | Latency | 50 active incidents, mixed writes | p95 ≤ 500 ms | Load | P2 |
| TC-35 | 1 | Declare usability | Observed users declare | ≤ 30 s, 1 screen | Manual | P2 |
| TC-36 | 1,6 | Accessibility | axe + keyboard + screen reader + 375 px width | No AA violations; severity not colour-only | Manual/Auto | P2 |
| TC-37 | 1,7 | XSS/injection | `<script>` and SQL strings in fields | Stored inert, escaped on output | Integration | P1 |
| TC-38 | 6,7,8 | E2E lifecycle | Declare → severity↑ → mitigate → resolve → reopen → resolve | All steps visible, history complete | E2E | P1 |

## Traceability matrix
| REQ | Test cases | Tasks |
|---|---|---|
| REQ-1 | TC-1,2,3,5,35,36,37,38 | T-10, T-11, T-12, T-27 |
| REQ-2 | TC-1,6 | T-9, T-10 |
| REQ-3 | TC-7,8 | T-5, T-6, T-8 |
| REQ-4 | TC-9,10 | T-5, T-7, T-8 |
| REQ-5 | TC-1,3,4,10,20 | T-10, T-15 |
| REQ-6 | TC-11,12,18,36,38 | T-14, T-18 |
| REQ-7 | TC-13,14,15,37,38 | T-13, T-17 |
| REQ-8 | TC-16,17,18,38 | T-14, T-18 |
| REQ-9 | TC-19,20,21 | T-15, T-17, T-18 |
| REQ-10 | TC-23,24 | T-9, T-19 |
| REQ-11 | TC-5,8,14,15,21,25,26 | T-3, T-17, T-24 |
| REQ-12 | TC-27,28 | T-9, T-22 |
| REQ-13 | TC-29,30,31,32 | T-20, T-21, T-23, T-28 |
| REQ-14 | TC-33 | T-9, T-26 |
| REQ-15 | TC-34 | T-25, T-28 |
| REQ-16 | TC-22 | T-16, T-18 |

## Exit criteria
100% of Must-requirement test cases (P1) pass; ≥ 90% of P2 pass with remaining waived in writing; ≥ 85% line coverage on service and guard code; no open Sev1/Sev2 defects; permission matrix (TC-26) fully green; outage drill (TC-30) passed on staging.
