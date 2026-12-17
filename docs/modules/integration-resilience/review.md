---
module: integration-resilience
doc: review
status: draft
updated: 2026-12-17
---

# Integration Resilience — Document Reviews

No code or UI exists yet, so these are design-stage reviews. Re-run `ui-review` and `ux-review` on the indicator (T-20) and admin page (T-21) once built.

## 1. Spec review
| # | Finding | Severity | Resolution |
|---|---|---|---|
| S-1 | All 17 REQs trace to FR-40/NFR or are marked design-derived (REQ-10, REQ-14); each has ≥1 design element, task and test | OK | – |
| S-2 | FR-40 says "retried" without limits; defaults in A-2 are assumptions | Medium | Confirm with team; all configurable |
| S-3 | Who may retry is unspecified | Medium | A-4: Responder/Admin; Stakeholder excluded |
| S-4 | Stale deliveries after long outage unclear | Medium | Q-1 |
| S-5 | Alerting channel may itself be the failed system | Medium | Q-3 |
| S-6 | Boundary with `incident-lifecycle` outbox retry could be confusing | Low | ADR-3 and dispatcher-only-writes-DB rule explain it |

## 2. UX review
| # | Finding | Severity | Recommendation |
|---|---|---|---|
| UX-1 | During an incident, a failure banner can distract from the main work | High | Small inline indicator on the affected item, summarised once at incident level; no modal or toast storms |
| UX-2 | Users need to know what is lost ("Slack was not notified of SEV1") | High | Reason in plain words plus what the integration failed to do, not only an error code |
| UX-3 | Manual retry must give feedback | Medium | Button shows in-progress, then success/failure result; disabled while running |
| UX-4 | Auto-retrying state is unclear to users | Medium | Show "Retrying (attempt 3 of 6, next in 5 m)" before it becomes "sync failed" |
| UX-5 | Timeline spam during flapping | Medium | Flap suppression (TC-22); one failure entry, one recovery entry |
| UX-6 | Stakeholders could be confused by technical sync errors | Low | Hidden from Stakeholders (Q-2) |
| UX-7 | Admin needs a quick overall health view | Low | Health endpoint + admin page showing breaker state and backlog |

## 3. UI review (spec level)
| # | Finding | Severity | Recommendation |
|---|---|---|---|
| UI-1 | Status must not rely on colour alone | High | Icon + text "Sync failed" + colour |
| UI-2 | Mobile use during incidents | Medium | Indicator and Retry usable at 375 px, targets ≥ 44 px |
| UI-3 | Screen reader users need retry outcome announced | Medium | Live region; covered by TC-38 |
| UI-4 | Times in local timezone | Low | Local time with UTC hover (NFR-10) |
| UI-5 | States to cover | Medium | retrying, sync failed, retrying-now, succeeded, cancelled, empty admin list, load error |

## 4. Design, plan, tasks, test review
| # | Finding | Severity | Resolution |
|---|---|---|---|
| D-1 | DB-backed queue is a single point of failure shared with core | Medium | Accepted for v1 (ADR-1); load test T-29 |
| D-2 | At-least-once means adapters carry dedupe burden | Medium | Contract test kit (T-6) and doc (T-7) |
| D-3 | Cancelled state is not in FR-40 | Low | Kept minimal (Q-4) |
| P-1 | Plan depends on lifecycle outbox timing | Medium | In-memory feed (T-3) |
| TS-1 | Time-based tests are brittle | Low | Controllable clock in strategy |
| T-1 | No task is larger than ~1 day | OK | – |

## 5. Verdict
Ready to build once Q-1 and Q-3 are triaged; both affect adapter behaviour and alerting, not the core framework. Highest-impact items: UX-1, UX-2, UX-4, UI-1, D-2.

## 6. Pre-implementation review (2026-12-17)
Method: spec, design, plan, tasks and test read against `requirements.md`, the decisions in `docs/CONTEXT.md` §2 and the CLAUDE.md invariants. `ui-review` and `ux-review` were applied at spec level (no UI exists). Tests were checked with the "Tests" checklist of `code-quality-review` and by tracing each REQ to its TCs. Sections 1–5 predate the decisions; this section wins on conflict.

### 6.1 Consistency with decisions and other modules
| # | Finding | Sev | Suggested fix |
|---|---|---|---|
| R-C1 | **Head-of-line blocking.** The claim query takes the oldest non-terminal job per `ordering_key`, and `sync_failed` stays until retried or cancelled, so it is non-terminal. One failed Slack post then blocks every later Slack post for that incident, including "resolved", until a human acts. | High | Ask the user. Option A: `sync_failed` does not block successors (accept out-of-order). Option B: it blocks, and the UI says so. Add TC-25 variants. |
| R-C2 | The adapter contract is event-driven only (`subscribes`, `buildDeliveries(event)`). Jira's **push is user-initiated** and its **poll is scheduled** ("Consumed: none"), so neither has an entry point. A poll tick that fails must not become a "sync failed" badge on an item. | High | Add `enqueue(delivery)` for non-event jobs and a job scope (item, incident or global). Fix this before P1 freezes the contract. |
| R-C3 | The decision "email admins via AWS SES when backlog alerts fire" (Q-3, 2026-12-17) is not in the docs: spec Q-3 is still open, and the design's alert list, tasks, tests and risk table do not mention email. | High | Add a REQ, a task (SES sender, an admin recipient list, SES outage fallback), a test and the alert text. |
| R-C4 | Three event vocabularies: this module (`integration.delivered|sync_failed|retry_requested|recovered`), timeline (`sync_failed|sync_recovered`), slack (`integration.slack.succeeded|failed`, T-17). | Med | The framework alone emits `integration.*`. Remove slack T-17. See timeline R-C1. |
| R-C5 | Two sources for "sync failed" on an action item: `integration_delivery.state` and `action_item.sync_state`. A retry runs here, so who updates `sync_state` on recovery? | Med | Derive `sync_state` from `integration.*` events, or call `recordSyncResult` from the framework. Write it in the design. |
| R-C6 | `integration.delivered` fires for every Slack message and is consumed only when an `externalRef` matters (Jira). That adds outbox volume for nothing. | Low | Publish it only when `externalRef` is returned. |
| R-C7 | Stale: the stack wording in the plan, and §5 waits for Q-1/Q-3. | Low | Refresh. |

### 6.2 UX review (flow and interaction)
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-UX1 | Q-1 (accepted) says stale deliveries are always sent. A Slack post of "Investigating" an hour after Resolved misleads people. The spec says "flagged by the adapter if desired". | Med | Make the flag mandatory for the Slack adapter when the delivery is older than N minutes ("delayed, sent 62 min late"). Does not change the decision. |
| R-UX2 | UX-4 above wants "Retrying (attempt 3 of 6, next in 5 m)", but the `integration-status` response has no attempt count or next-attempt time. | Med | Add `attempts`, `maxAttempts`, `nextAttemptAt` to the response. |
| R-UX3 | No page slot for the incident-level indicator (see visibility R-UX4). Without it, "sync failed" may only appear on action items. | Med | Agree the slot in visibility T-22. |
| R-UX4 | Manual retry by many people on one job: UX-3 covers the disabled button, but another user's retry should update the first user's view (poll) so it does not show "failed" after recovery. | Low | Add to TC-13 (two sessions). |

### 6.3 UI review (spec level)
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-UI1 | `cancelled` and `retrying` states exist in the state machine but only "sync failed" has a defined look. | Low | One badge table: state, text, icon, action. |
| R-UI2 | The Admin delivery table at 375 px: columns (integration, target, state, error, time, actions) need a card layout, and the error summary must wrap. | Low | Add to T-21. |
| R-UI3 | Error summaries come from adapters. Long text and non-English provider messages need truncation with a full-text expand, and they must pass the redactor first. | Low | Add to T-20. |

### 6.4 Test-case review
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-T1 | No test that a `sync_failed` job does or does not block later jobs (R-C1). TC-25 only covers a retrying head. | High | Add once decided. |
| R-T2 | Breaker: TC-27/28 cover open and recovery. A failed half-open probe (re-open, `next_probe_at` reset) and "many deferred jobs drain at once after recovery and hit provider 429" are not covered. | Med | Add a failed-probe case and a rate-limited drain case. |
| R-T3 | Chaos list (T-28) names a DB blip, but only TC-24 (worker crash) exists. A DB failure mid-claim, and a lease that expires while a slow call is still running (double execution), have no TC. | Med | Add. |
| R-T4 | No test for non-event jobs (R-C2). | High | Add to the contract kit (TC-33). |
| R-T5 | The new SES alert (R-C3) has no test. TC-31 only asserts an alert fires. | Med | Assert that the email is sent once per alert, not per tick, and that an SES failure is logged. |
| R-T6 | TC-6 checks the backoff within ±20 %; a manual retry's restarted schedule (REQ-7 resets attempts) is not asserted. | Low | Extend TC-15. |

### 6.5 Verdict
Request changes before P1: R-C2 (the contract must be able to carry push and poll), R-C3 (a recorded decision with no coverage) and R-C1 (a design hole that contradicts the goal of isolation). The rest of the design (state machine, lease, idempotency key, breaker) is strong.
