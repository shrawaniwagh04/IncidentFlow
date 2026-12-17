---
module: action-item
doc: test
status: draft
updated: 2026-12-17
---

# Action Item — Test

## Strategy
- **Unit:** status rules, overdue predicate, validation, authz guard.
- **Integration:** API + real test DB (constraints, privileges, outbox, indexes).
- **E2E:** create on incident → appears in "my items" → complete → timeline event received.
- **Manual/usability:** keyboard, screen reader, mobile.
- **Non-functional:** load (k6 or equivalent), axe + manual a11y.
- **Data:** users Admin, Responder A, Responder B, Stakeholder, one inactive user; incidents Active, Resolved, Archived; ~5 000 items for load; fixed clock for overdue tests.
- **Environments:** CI (ephemeral DB), staging.

## Test cases
| TC | REQ | Scenario | Steps | Expected | Type | Pri |
|---|---|---|---|---|---|---|
| TC-1 | 1 | Create happy path | Responder POSTs valid item on active incident | 201, status Open, `AI-n`, appears in list and owner's "my items" | Integration | P1 |
| TC-2 | 1 | Missing owner / due date / title / bad priority | POST invalid | 400 field errors, nothing stored | Integration | P1 |
| TC-3 | 1 | Over-length title/description | POST 201-char title | 400 | Unit | P2 |
| TC-4 | 1 | Inactive or unknown owner | POST with deactivated user | 422 | Integration | P1 |
| TC-5 | 1,10 | Stakeholder creates | POST as Stakeholder | 403 | Integration | P1 |
| TC-6 | 1 | Unknown incident | POST on INC-9999 | 404 | Integration | P2 |
| TC-7 | 2,9 | Edit fields | PATCH title, owner, due date, priority | 200; change row has before/after | Integration | P1 |
| TC-8 | 2,10 | Stakeholder edits | PATCH as Stakeholder | 403 | Integration | P1 |
| TC-9 | 3 | Status transitions incl. reopen | Open→In progress→Done→Open | All 200; `completed_at` set then cleared | Integration | P1 |
| TC-10 | 3 | Won't do without reason / blank / >1000 chars | POST status wont_do | 422/400; status unchanged | Integration | P1 |
| TC-11 | 3 | Won't do with reason | POST with reason | 200; reason stored and returned | Integration | P1 |
| TC-12 | 3 | Same-status request | Set to current | 422 no change | Unit | P2 |
| TC-13 | 4 | Create on Resolved incident | POST | 201 | Integration | P1 |
| TC-14 | 4 | Create/complete on archived incident | POST, then Done | 201, 200 | Integration | P1 |
| TC-15 | 4 | Item remains after incident resolves | Resolve incident, GET item | Still returned and editable | Integration | P2 |
| TC-16 | 5 | Per-incident list and filter | Items in 4 statuses; filter by each | Only matching items; all statuses with no filter | Integration | P1 |
| TC-17 | 6 | My items default | Owner has Open, In progress, Done, Won't do | Default list shows Open and In progress only | Integration | P1 |
| TC-18 | 6 | My items cross-incident, sort, link | Items on 3 incidents; sort by due date and priority | Sorted correctly; each has incident `publicId` | Integration | P1 |
| TC-19 | 6 | Pagination | 60 items, size 25 | 3 pages; size > 100 capped | Integration | P2 |
| TC-20 | 7 | Overdue predicate | Due yesterday (Open), yesterday (Done), today (Open), tomorrow (Open); fixed clock | Only yesterday-Open is overdue; due today is not | Unit | P1 |
| TC-21 | 7 | Overdue list and owner filter | `overdue=true`, `overdue=true&owner=B` | Correct sets across incidents | Integration | P1 |
| TC-22 | 7 | Items on archived incident in views | Archived incident item overdue | Appears (per A-6/Q-1) | Integration | P2 |
| TC-23 | 8 | Events per change | Create, edit, status, done | Matching outbox rows in same txn; `completed` on Done; payload has incidentId | Integration | P1 |
| TC-24 | 8 | Consumer outage | Timeline consumer fails; complete item | 200; event retried with backoff and delivered after recovery | Integration | P1 |
| TC-25 | 8 | Rollback consistency | Force failure after change insert | No item change and no outbox row | Integration | P2 |
| TC-26 | 8 | Idempotent redelivery | Replay an event | Consumer handles duplicate by `eventId` | Integration | P2 |
| TC-27 | 9 | Attribution | Each write type | Change row has the actor | Integration | P1 |
| TC-28 | 9 | Audit immutability | UPDATE/DELETE `action_item_change` via app role | Denied by DB | Integration | P1 |
| TC-29 | 10 | Unauthenticated calls and full role×route matrix | Call every route per role | 401 / matches design matrix | Integration | P1 |
| TC-30 | 11 | Sync fields returned and write-protected | GET item; try to PATCH `externalKey`, `syncState` | Fields returned; PATCH ignores/rejects them | Integration | P1 |
| TC-31 | 11 | `recordSyncResult` synced then failed | Call interface | Fields updated, `sync` change row, `sync_changed` event; status untouched; item still editable | Integration | P1 |
| TC-32 | 11 | Sync error sanitisation | Pass an error containing a token-like string | Stored value redacted, not logged | Unit | P2 |
| TC-33 | 12 | `applyExternalStatus` | Jira says Done | Item Done, actor_type system / `jira-sync`, `completed` event, no 409 | Integration | P1 |
| TC-34 | 12,3 | External Won't do without reason | Interface sets wont_do, no reason | Rejected (rule applies) or default reason "Closed in Jira" per decision in T-19 | Integration | P2 |
| TC-35 | 13 | No delete | DELETE route / SQL delete | 404/405; DB denies | Integration | P1 |
| TC-36 | 14 | Stale version | Two clients PATCH same version | First 200, second 409 with current item | Integration | P1 |
| TC-37 | 15 | UTC and date types | Client TZ = IST | ISO-8601 UTC timestamps; `dueDate` plain date | Integration | P2 |
| TC-38 | 16 | Latency | 5 000 items, 200 users, mixed ops | Writes p95 ≤ 500 ms; lists p95 ≤ 2 s | Load | P2 |
| TC-39 | 1,3,7 | Accessibility | axe, keyboard-only, screen reader, 375 px | No AA violations; overdue and status not colour-only; dialog focus trapped | Manual/Auto | P2 |
| TC-40 | 1,2 | Injection/XSS | `<script>` and SQL in title/description | Stored inert, escaped on output | Integration | P1 |
| TC-41 | 1,3,6,8 | E2E follow-up flow | Create → appears in my items → Done → timeline shows entries | All steps visible | E2E | P1 |

## Traceability matrix
| REQ | Test cases | Tasks |
|---|---|---|
| REQ-1 | TC-1,2,3,4,5,6,39,40,41 | T-1, T-2, T-3, T-4, T-22 |
| REQ-2 | TC-7,8,40 | T-5, T-8, T-9 |
| REQ-3 | TC-9,10,11,12,39,41 | T-6, T-8, T-9, T-22 |
| REQ-4 | TC-13,14,15 | T-2, T-3 |
| REQ-5 | TC-16 | T-3, T-4 |
| REQ-6 | TC-17,18,19,41 | T-11, T-12 |
| REQ-7 | TC-20,21,22,39 | T-11, T-12, T-13, T-22 |
| REQ-8 | TC-23,24,25,26,41 | T-16 |
| REQ-9 | TC-7,27,28 | T-14, T-15, T-17 |
| REQ-10 | TC-5,8,29 | T-3, T-8, T-21 |
| REQ-11 | TC-30,31,32 | T-18, T-19, T-20 |
| REQ-12 | TC-33,34 | T-19 |
| REQ-13 | TC-35 | T-1 |
| REQ-14 | TC-36 | T-7, T-9 |
| REQ-15 | TC-37 | T-1, T-13 |
| REQ-16 | TC-19,38 | T-10, T-11, T-23, T-24 |

## Exit criteria
100% of P1 cases pass; ≥ 90% of P2 pass with remaining waived in writing; ≥ 85% line coverage on service and guard code; no open Sev1/Sev2 defects; permission matrix (TC-29) fully green; outage drill (TC-24) passed on staging; load targets (TC-38) met.
