---
module: slack-integration
doc: test
status: draft
updated: 2026-12-17
---

# Slack Integration — Test

## Strategy
- **Unit:** signature verifier, error classifier, message builder, channel-name builder, ID parsing.
- **Integration:** handlers against a fake Slack server (success, 429, 5xx, timeouts, error codes); API + test DB for config and idempotency.
- **E2E:** one pass in a real test Slack workspace (declare → channel → announce → slash commands).
- **Manual:** admin page usability and a11y; message readability on mobile Slack.
- **Non-functional:** ack latency, secret-leak scan, outage drill.
- **Data:** users Admin, IC-Responder, Responder (mapped), Responder (unmapped), Stakeholder (mapped), deactivated user; announce channel; one incident with 3 responders.

## Test cases
| TC | REQ | Scenario | Steps | Expected | Type | Pri |
|---|---|---|---|---|---|---|
| TC-1 | 1 | Save config | Admin PUT channel, toggle, secrets | 200; GET returns `configured: true`, no secret values | Integration | P1 |
| TC-2 | 1 | Non-admin config access | GET/PUT as Responder | 403 | Integration | P1 |
| TC-3 | 1 | Invalid token / channel | PUT bad token; unknown channel | 422 / 400, config unchanged | Integration | P1 |
| TC-4 | 1,13 | Secrets in logs/responses | Save, test, fail calls; scan logs and responses | No token or signing-secret value | Integration | P1 |
| TC-5 | 2 | Declare creates channel | Declare with toggle on | Channel `inc-n-slug` created; IC + mapped responders invited; summary pinned | Integration | P1 |
| TC-6 | 2 | Toggle off | Declare with toggle off | No channel; announcement only | Integration | P1 |
| TC-7 | 2 | Channel name collision / long title / special chars | Declare two similar titles; 200-char title | Suffix added; name valid and ≤ 80 chars | Unit | P2 |
| TC-8 | 3 | Unmapped responder | Responder has no Slack email match | Skipped; summary lists "not invited" | Integration | P1 |
| TC-9 | 3,9 | Email mapping and refresh | Link by email; change email in Slack | Mapped once, cached, refreshed after miss | Integration | P2 |
| TC-10 | 4 | Declaration announce | Declare | Announce channel gets one message with ID, title, SEV, link | Integration | P1 |
| TC-11 | 4 | Severity and status change | IC changes each, with reason | Messages show actor, old→new, reason in both channels | Integration | P1 |
| TC-12 | 4 | Resolve and reopen | Resolve, reopen | Posts for each; resolve includes summary | Integration | P2 |
| TC-13 | 5 | Stakeholder update | Responder posts update | Appears in both channels with status | Integration | P1 |
| TC-14 | 4,5 | Mention injection | Title contains `<!channel>` | Rendered inert, no ping | Unit | P1 |
| TC-15 | 6 | Open declare modal | Mapped Responder runs `/incident declare` | Modal opens ≤ 3 s | E2E | P1 |
| TC-16 | 6,9 | Submit declare | Fill modal (including a different IC) and submit | Incident created with that IC, attributed to the user, link posted back | E2E | P1 |
| TC-17 | 6 | Modal validation | Submit without services/title, or with the declarer picked as IC, or an IC with no mapped/active app user | Inline modal errors, nothing created | Integration | P2 |
| TC-18 | 9 | Stakeholder declares | Mapped Stakeholder runs command | Ephemeral "no permission"; nothing created | Integration | P1 |
| TC-19 | 9 | Unmapped or deactivated user | Run any command | Ephemeral explanation, no write | Integration | P1 |
| TC-20 | 7 | Note by ID | `/incident note INC-12 text` | Timeline note by that user | Integration | P1 |
| TC-21 | 7 | Note inferred in incident channel | Run without ID in incident channel | Note on that incident | Integration | P2 |
| TC-22 | 7 | Unknown ID / empty text | Run with bad input | Ephemeral error, no note | Integration | P2 |
| TC-23 | 7 | Message shortcut | "Add to timeline" on a message | Note with message text and permalink | E2E | P2 |
| TC-24 | 8 | Invalid signature | POST with wrong signature | 401, no side effects | Unit | P1 |
| TC-25 | 8 | Stale timestamp / replay | POST with 6-minute-old timestamp | 401 | Unit | P1 |
| TC-26 | 8 | Valid signature | Correct signing of raw body | Accepted | Unit | P1 |
| TC-27 | 10 | Slack down on status change | Fake Slack 500; IC changes status | Core 200 within normal latency; job reported retryable | Integration | P1 |
| TC-28 | 10 | Slow Slack | Fake Slack delays 30 s | Call times out at 10 s; core unaffected | Integration | P1 |
| TC-29 | 10 | Resilience wiring | Fail then recover Slack | Retry succeeds; "sync failed" shown and manual retry works (via `integration-resilience`) | E2E | P1 |
| TC-30 | 11 | Ack latency | Command with slow downstream | Ack ≤ 3 s; follow-up arrives later | Integration | P1 |
| TC-31 | 12 | Redelivered declared event | Dispatch event twice | One channel, one set of messages | Integration | P1 |
| TC-32 | 12 | Retry after partial success | Fail after channel create, retry | Existing channel reused; no duplicate posts | Integration | P1 |
| TC-33 | 14 | 429 handling | Fake returns 429 Retry-After 5 | Classified retryable with delay | Unit | P2 |
| TC-34 | 14 | Permanent errors | `invalid_auth`, `channel_not_found` | Classified permanent; config status = failing | Unit | P2 |
| TC-35 | 15 | Test connection | Valid / missing scope | Ok with test post / lists missing scopes | Integration | P2 |
| TC-36 | 16 | Metrics and logs | Run mixed calls | Counters and structured logs present, no secrets | Integration | P2 |
| TC-37 | 1,4 | Accessibility | axe + keyboard on admin page; message text fallback | No AA violations; severity not emoji-only | Manual/Auto | P2 |

## Traceability matrix
| REQ | Test cases | Tasks |
|---|---|---|
| REQ-1 | TC-1,2,3,4,37 | T-6, T-7, T-9, T-26 |
| REQ-2 | TC-5,6,7 | T-13, T-16 |
| REQ-3 | TC-8,9 | T-10, T-11 |
| REQ-4 | TC-10,11,12,14,37 | T-14, T-15 |
| REQ-5 | TC-13,14 | T-14, T-15 |
| REQ-6 | TC-15,16,17 | T-1, T-20 |
| REQ-7 | TC-20,21,22,23 | T-21 |
| REQ-8 | TC-24,25,26 | T-18 |
| REQ-9 | TC-9,16,18,19 | T-11, T-20, T-21, T-22 |
| REQ-10 | TC-27,28,29 | T-5, T-12, T-17, T-23 |
| REQ-11 | TC-30 | T-19 |
| REQ-12 | TC-31,32 | T-10, T-12, T-13, T-15 |
| REQ-13 | TC-4 | T-2, T-7, T-25 |
| REQ-14 | TC-33,34 | T-3, T-24 |
| REQ-15 | TC-35 | T-8, T-9 |
| REQ-16 | TC-36 | T-24 |

## Exit criteria
All P1 cases pass; ≥ 90% of P2 pass with waivers in writing; ≥ 85% line coverage on handlers, verifier and classifier; no open Sev1/Sev2 defects; TC-29 outage drill and TC-4 secret scan green; one successful run in the real test workspace.
