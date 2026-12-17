---
module: jira-integration
doc: test
status: draft
updated: 2026-12-17
---

# Jira Integration — Test

## Strategy
- **Unit:** status mapping, payload builder (ADF), URL validation, redaction, JQL building.
- **Integration:** API + test DB + fake Jira (recorded fixtures, failure injection: 401, 403, 400, 429, 5xx, timeout).
- **Contract:** `action-item` and `integration-resilience` stubs against the agreed interfaces.
- **E2E (sandbox):** real Jira Cloud sandbox project: configure → push → change status in Jira → observe sync.
- **Manual/a11y:** admin screens, push states, keyboard/screen reader.
- **Data:** users Admin, IC, Responder, Stakeholder; action items in each status; Jira statuses To Do/In Progress/Done/custom; resolution "Won't Do".

## Test cases
| TC | REQ | Scenario | Steps | Expected | Type | Pri |
|---|---|---|---|---|---|---|
| TC-1 | 1 | Save config | Admin PUTs URL, email, token | 200; GET shows `tokenSet:true`, no token field | Integration | P1 |
| TC-2 | 1 | Token never leaks | Inspect all API responses, logs, DB, audit after save/test/error | Token absent everywhere | Integration | P1 |
| TC-3 | 1 | Update without token | PUT without `token` | Existing token kept | Integration | P2 |
| TC-4 | 1,15 | Rotate token | PUT new token | Audit `token_rotated`, value not logged | Integration | P1 |
| TC-5 | 1 | Invalid site URL (http, non-atlassian host, internal IP) | PUT | 400; no outbound call | Unit/Int | P1 |
| TC-6 | 2 | Test connection pass/fail reasons | Good token; bad token; no permission; timeout | `ok` or reason (401/403/timeout), token not echoed | Integration | P1 |
| TC-7 | 3 | Project and issue type lists | GET lookups; PUT project | Lists from Jira; selection stored | Integration | P1 |
| TC-8 | 4 | Field/priority mapping saved and validated | PUT valid; PUT referencing unknown field | 200; 422 | Integration | P1 |
| TC-9 | 4 | Required custom field via `fixedFields` | Project with mandatory field | Issue creates successfully | E2E | P2 |
| TC-10 | 5 | Status map with fallback | Custom Jira status unmapped | Falls back to category | Unit | P1 |
| TC-11 | 6 | Push returns immediately | POST push with slow fake Jira | 202 ≤ 500 ms p95; work done async | Integration | P1 |
| TC-12 | 6,14 | Push permissions | Responder, IC, Admin vs Stakeholder | 202 ×3; 403 | Integration | P1 |
| TC-13 | 7 | Issue content | Push item with all fields | Issue has summary, description, priority, due date, label, INC-n link; key/URL stored on item | E2E | P1 |
| TC-14 | 8 | Duplicate push rejected | Push twice | Second 409 | Integration | P1 |
| TC-15 | 8 | Retry does not duplicate | Create succeeds in Jira but response times out; retry | Existing issue found by label; linked once | Integration | P1 |
| TC-16 | 8 | Concurrent pushes | Two simultaneous requests | One issue, one 409/ignored | Integration | P2 |
| TC-17 | 9 | Status sync | Move issue to Done in Jira | Item Done within 5 min | E2E | P1 |
| TC-18 | 9 | Sync lag measure | 50 linked issues, change 10 | p95 lag ≤ 5 min | Load | P2 |
| TC-19 | 9,17 | Batching | 250 linked issues | ≤ 3 queries per tick | Integration | P2 |
| TC-20 | 10 | Attribution and timeline | Sync a status | Source "Jira sync", audit row, timeline entry (via action-item) | Contract | P1 |
| TC-21 | 11 | Won't do mapping | Resolve with "Won't Do" | Item Won't do, reason "Closed in Jira: Won't Do" | Integration | P1 |
| TC-22 | 10 | Terminal items stop polling | Item Done | Not in next poll batch | Unit | P2 |
| TC-23 | 12 | Owner not in Jira | Owner email unknown | Issue unassigned, reason recorded, push succeeds | Integration | P2 |
| TC-24 | 13 | Jira timeout/5xx on push | Inject failure | Core item actions unaffected; `retryable` reported to resilience | Integration | P1 |
| TC-25 | 13 | Permanent error (400 field, 403) | Inject | `permanent` with message; no infinite retry here | Integration | P1 |
| TC-26 | 13 | Jira outage drill | Disable Jira for 30 min | Declare/status/notes still work | E2E | P1 |
| TC-27 | 14 | Config routes by role | Non-admin on all config routes | 403 | Integration | P1 |
| TC-28 | 15 | Config audit | Change config and mapping | Audit rows with actor, time | Integration | P1 |
| TC-29 | 16 | Not configured/disabled | Disabled config | Push control disabled with explanation; existing links visible | E2E | P2 |
| TC-30 | 17 | 429 handling | Inject 429 with Retry-After | Waits, no tight retry loop | Integration | P2 |
| TC-31 | 18 | Metrics and logs | Run push and sync | Counts, latency, last poll age present; no secrets | Integration | P2 |
| TC-32 | 6,7 | Injection | Title with `"`, JQL/markup characters | Escaped into ADF; JQL only from validated keys | Unit | P1 |
| TC-33 | 1,4,16 | Accessibility | axe, keyboard, screen reader, 375 px | No AA violations; sync state not colour-only | Manual/Auto | P2 |

## Traceability matrix
| REQ | Test cases | Tasks |
|---|---|---|
| REQ-1 | TC-1,2,3,4,5,33 | T-4, T-5, T-7, T-11, T-27 |
| REQ-2 | TC-6 | T-8, T-11 |
| REQ-3 | TC-7 | T-9, T-11 |
| REQ-4 | TC-8,9,33 | T-12, T-13, T-14 |
| REQ-5 | TC-10 | T-12, T-13, T-23 |
| REQ-6 | TC-11,12,32 | T-18, T-19, T-21 |
| REQ-7 | TC-13,32 | T-16, T-19, T-21 |
| REQ-8 | TC-14,15,16 | T-15, T-18, T-19 |
| REQ-9 | TC-17,18,19,22 | T-22, T-24 |
| REQ-10 | TC-20,22 | T-24 |
| REQ-11 | TC-21 | T-13, T-23 |
| REQ-12 | TC-23 | T-17 |
| REQ-13 | TC-24,25,26 | T-2, T-6, T-25 |
| REQ-14 | TC-12,27 | T-7, T-18, T-28 |
| REQ-15 | TC-4,28 | T-4, T-10 |
| REQ-16 | TC-29,33 | T-18, T-20, T-21 |
| REQ-17 | TC-19,30 | T-6, T-22 |
| REQ-18 | TC-31 | T-6, T-26, T-27 |

## Exit criteria
All P1 cases pass; ≥ 90% of P2 pass with remaining waived in writing; ≥ 85% line coverage on mapping, client and workers; TC-2 and TC-26 green; sandbox E2E run recorded; no open Sev1/Sev2 defects.
