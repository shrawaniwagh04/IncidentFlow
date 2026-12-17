---
module: incident-timeline
doc: test
status: draft
updated: 2026-12-17
---

# Incident Timeline — Test

## Strategy
- **Unit:** event→entry templates, backdating rule, Markdown escaping, ordering comparator.
- **Integration:** API + test DB (constraints, privileges, outbox), consumer with duplicate/out-of-order feeds.
- **Contract:** event schema between lifecycle/other producers and this consumer; `incident.status_update_posted` for Slack.
- **E2E:** write note → correction → update → export in the browser, by role.
- **Manual/usability/a11y:** screen reader, keyboard, 375 px.
- **Non-functional:** load (2 000-entry incident, 50 concurrent incidents).
- **Data:** users Admin, Responder, Stakeholder; incidents Active, Resolved, Archived; golden Markdown fixtures.

## Test cases
| TC | REQ | Scenario | Steps | Expected | Type | Pri |
|---|---|---|---|---|---|---|
| TC-1 | 1 | No edit/delete routes | PUT/PATCH/DELETE an entry | 404/405 | Integration | P1 |
| TC-2 | 1 | DB immutability | UPDATE/DELETE `timeline_entry` and `status_update` as app role | Denied by DB | Integration | P1 |
| TC-3 | 2 | Lifecycle events create entries | Deliver each lifecycle event type | One entry each with actor, UTC time, readable text | Integration | P1 |
| TC-4 | 2 | Other-module events | Deliver roles/action-item/integration sample events | Entries created; unmapped type uses generic text | Integration | P2 |
| TC-5 | 3 | Duplicate event | Deliver same eventId twice | One entry | Integration | P1 |
| TC-6 | 3 | Per-incident order | Deliver events in outbox order, with redelivery | Entry order preserved | Integration | P1 |
| TC-7 | 3 | Malformed event | Deliver bad payload then a valid event | Bad one dead-lettered, valid one processed | Integration | P1 |
| TC-8 | 3 | Replay backfill | Replay full outbox | No duplicates, full timeline | Integration | P2 |
| TC-9 | 4 | Add note | Responder POST note | 201, actor set, `occurred_at` = `recorded_at` ±1 s | Integration | P1 |
| TC-10 | 4 | Backdated note | `occurredAt` = now−10 min | Stored; `recorded_at` ≈ now; appears in correct position | Integration | P1 |
| TC-11 | 4 | Future date | `occurredAt` = now+1 h | 422 | Integration | P1 |
| TC-12 | 4 | Before declaration | `occurredAt` < `declared_at` | 422 | Integration | P1 |
| TC-13 | 4 | Body validation | Empty, 4001 chars, only whitespace | 400 | Unit | P1 |
| TC-14 | 4,10 | Stakeholder adds note | POST as Stakeholder | 403 | Integration | P1 |
| TC-15 | 5 | Correct a note | POST correction | New entry; original unchanged; "corrected by" derived | Integration | P1 |
| TC-16 | 5 | Correct a system entry | POST correction on system entry | 201 | Integration | P2 |
| TC-17 | 5 | Cross-incident / unknown target | Target from other incident or missing | 404/422 | Integration | P1 |
| TC-18 | 6 | Post update | Responder POST on Mitigating incident | 201; snapshot = Mitigating; system entry added; incident status unchanged | Integration | P1 |
| TC-19 | 6 | Update validation | Empty / 2001 chars | 400 | Unit | P1 |
| TC-20 | 6 | Updates stored separately | Post update | Not returned by `GET timeline` as a note; system entry only | Integration | P2 |
| TC-21 | 7 | Stakeholder reads updates | GET updates as Stakeholder | 200 with updates only | Integration | P1 |
| TC-22 | 7,10 | Stakeholder blocked from timeline/export | GET timeline, export, notes as Stakeholder | 403 | Integration | P1 |
| TC-23 | 7 | No internal leakage | Update/response payloads inspected | No note text, reasons or internal fields | Integration | P1 |
| TC-24 | 8 | Event on post | Post update | Outbox row `incident.status_update_posted` same transaction | Integration | P1 |
| TC-25 | 8 | Slack down | Make consumer fail; post update | 201; event retried after recovery | Integration | P1 |
| TC-26 | 8 | Rollback consistency | Force failure after update insert | No update, entry or outbox row | Integration | P2 |
| TC-27 | 9 | Export content | Incident with notes, correction, update | Markdown with header, updates, timeline chronological, UTC | Integration | P1 |
| TC-28 | 9 | Export escaping | Notes with `<script>`, `[x](javascript:...)`, backticks, `#` | Rendered inert/escaped; matches golden file | Unit | P1 |
| TC-29 | 9 | Export determinism | Export twice | Byte-identical | Unit | P2 |
| TC-30 | 9,10 | Export download | GET as Responder / Stakeholder | 200 attachment `INC-n-timeline.md` / 403 | Integration | P1 |
| TC-31 | 10 | Unauthenticated | Every route without session | 401 | Integration | P1 |
| TC-32 | 10 | Full permission matrix | Route × role | Matches design matrix | Integration | P1 |
| TC-33 | 11 | Attribution and UTC | Write each type | Actor stored; ISO-8601 UTC returned; UI shows local time | E2E | P1 |
| TC-34 | 12 | Ordering with backdate and ties | Mixed backdated, equal times | Order by `occurred_at`, then seq; stable | Unit | P1 |
| TC-35 | 13 | Latency | 50 incidents, mixed writes | p95 ≤ 500 ms | Load | P2 |
| TC-36 | 13 | Large timeline read | 2 000 entries, paginate | p95 page ≤ 2 s | Load | P2 |
| TC-37 | 14 | Polling by seq | Poll `since` with backdated insert between polls | Backdated entry returned in next poll, none missed | Integration | P1 |
| TC-38 | 15 | Archived incident | POST note/update | 422 | Integration | P2 |
| TC-39 | 15 | Resolved incident | POST note/update | 201 | Integration | P2 |
| TC-40 | 1,5 | Accessibility | axe, keyboard, screen reader, 375 px; system/manual/correction distinguishable without colour | No AA violations | Manual/Auto | P2 |
| TC-41 | 4,6 | XSS/injection in UI | Script and HTML in notes/updates | Escaped on render | E2E | P1 |

## Traceability matrix
| REQ | Test cases | Tasks |
|---|---|---|
| REQ-1 | TC-1,2,40 | T-1, T-2, T-12, T-14, T-24 |
| REQ-2 | TC-3,4 | T-3, T-5 |
| REQ-3 | TC-5,6,7,8 | T-3, T-4, T-6, T-25 |
| REQ-4 | TC-9,10,11,12,13,14,41 | T-7, T-11, T-13 |
| REQ-5 | TC-15,16,17,40 | T-8, T-11, T-12, T-24 |
| REQ-6 | TC-18,19,20,41 | T-14, T-15, T-16, T-18 |
| REQ-7 | TC-21,22,23 | T-16, T-18, T-22 |
| REQ-8 | TC-24,25,26 | T-15, T-17 |
| REQ-9 | TC-27,28,29,30 | T-19, T-20, T-21 |
| REQ-10 | TC-14,22,30,31,32 | T-11, T-16, T-20, T-22 |
| REQ-11 | TC-33 | T-1 |
| REQ-12 | TC-34 | T-1, T-10, T-12 |
| REQ-13 | TC-35,36 | T-23, T-25 |
| REQ-14 | TC-37 | T-10, T-26 |
| REQ-15 | TC-38,39 | T-9 |

## Exit criteria
100% of P1 cases pass; ≥ 90% of P2 pass with remaining waived in writing; ≥ 85% line coverage on service, consumer and exporter; no open Sev1/Sev2 defects; permission matrix (TC-32) and Slack-down drill (TC-25) green; golden export tests (TC-27–29) stable.
