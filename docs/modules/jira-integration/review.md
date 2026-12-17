---
module: jira-integration
doc: review
status: draft
updated: 2026-12-17
---

# Jira Integration — Document Reviews

No code or UI exists, so `ui-review` and `ux-review` cannot run on built components. These are design-stage reviews. Re-run those skills after T-11, T-14 and T-21.

## 1. Spec review
| # | Finding | Severity | Resolution |
|---|---|---|---|
| S-1 | All 18 REQs trace to FR-37/38/39, NFR-4/5/6/9/11 and have ≥1 design element, task and test | OK | – |
| S-2 | FR-40 overlaps: failure handling is split with `integration-resilience`; boundary stated in scope and REQ-13 | Medium | Contract in T-2; keep in sync with that module's spec |
| S-3 | FR-38 says "poll or webhook" without choice | Medium | Decided polling in design (ADR-1); Q-2 kept open |
| S-4 | Direction of sync is unstated (are Jira edits to title/assignee synced?) | Medium | A-3/A-5 assume status only; Q-3, Q-4 need confirmation |
| S-5 | Interface to `action-item` is assumed, since that module doesn't exist | High | Listed under Dependencies; T-1 stubs it; must be reconciled when `action-item` is created |
| S-6 | Reopened Jira issues after Done are missed (polling stops) | Low | Q-5 |
| S-7 | REQ-17/18 are Should and partly NFRs | Info | Kept for traceability |

## 2. UX review
| # | Finding | Severity | Recommendation |
|---|---|---|---|
| UX-1 | Push is asynchronous; user needs instant feedback | High | Show "Pushing…" immediately, then key link; no page reload (FR-20 style update) |
| UX-2 | Admin must know whether the connection works before leaving config | Medium | Test button with specific reasons; save does not require test pass but warns |
| UX-3 | Responders don't know why push is unavailable | Medium | Disabled control with explanation and "ask an Admin" (REQ-16); Stakeholders don't see the button |
| UX-4 | Status changes from Jira appear without explanation | Medium | Show "Updated from Jira" source on the item and timeline entry |
| UX-5 | Mapping editors are error-prone | Medium | Defaults prefilled, validation against Jira on save, inline errors |
| UX-6 | Duplicate push attempt | Low | Button replaced by link after success; 409 handled with friendly message |
| UX-7 | Failure display is owned by `integration-resilience` | Info | Reuse its "sync failed + retry" component; do not build a second one |

## 3. UI review (spec level)
| # | Finding | Severity | Recommendation |
|---|---|---|---|
| UI-1 | Token field must be masked, never prefilled, with "set" indicator and replace action | High | In T-11 |
| UI-2 | Sync/push states (pending, linked, failed, disabled) must not rely on colour alone | High | Text + icon; TC-33 |
| UI-3 | Jira key shown as external link with accessible name ("PROJ-123, opens in Jira") | Medium | In T-21/T-29 |
| UI-4 | Mapping tables need keyboard operability and labelled selects; usable at 375 px | Medium | T-29 |
| UI-5 | State coverage: loading lists from Jira, empty projects, Jira unreachable on admin screens | Medium | Add to T-11/T-14 acceptance |

## 4. Design, plan, tasks, test review
| # | Finding | Severity | Resolution |
|---|---|---|---|
| D-1 | Service-account attribution hides the real user in Jira | Low | Issue description names the Incident Flow user (plan risk) |
| D-2 | Label-based idempotency depends on Jira indexing delay | Medium | `jira_push` row is primary guard; label lookup is fallback; TC-15/16 |
| D-3 | SSRF risk from admin-supplied URL | High | Restricted to https `*.atlassian.net`; TC-5 |
| P-1 | Hard dependency on two modules not yet written | Medium | P0 stubs; reconcile on creation |
| TS-1 | Real Jira behaviour (ADF, create-meta) can't be proven with fakes | Medium | Sandbox E2E in T-30 |

## 5. Verdict
Ready for build planning once S-5 is reconciled with `action-item` and `integration-resilience`. Triage Q-1 to Q-7 before P2; Q-1 (OAuth) and Q-6 (mandatory custom fields) can change scope.

## 6. Pre-implementation review (2026-12-17)
Method: spec, design, plan, tasks and test read against `requirements.md`, the decisions in `docs/CONTEXT.md` §2 and the CLAUDE.md invariants. `ui-review` and `ux-review` were applied at spec level (no UI exists). Tests were checked with the "Tests" checklist of `code-quality-review` and by tracing each REQ to its TCs. Sections 1–5 predate the decisions; this section wins on conflict.

### 6.1 Consistency with decisions and other modules
| # | Finding | Sev | Suggested fix |
|---|---|---|---|
| R-C1 | The accepted decision Q-5 says **keep polling Done items for 7 days**. The docs say the opposite: REQ-9 ("non-terminal"), the sync flow, T-24 ("stop polling on terminal"), TC-22 ("Terminal items stop polling") and A-6. | High | Update REQ-9, T-24 and TC-22 (invert it: a Done item is polled until day 7, then dropped). The `listLinked(system, nonTerminalOnly)` signature cannot express this; add a `terminalSince` window. |
| R-C2 | Names and signatures disagree with `action-item` (`external_key`, `external_url`, `sync_state`, `sync_error`; `applyExternalStatus(id, status, reason?)`). Here: `jira_issue_key`, `jira_issue_url`, `jira_last_status`, `jira_sync_state`, `applyExternalStatus(id, status, reason, source)`. S-5 and T-1 still say the action-item interface is "assumed" and should be "stubbed". | High | Adopt action-item's names and settle `jira_last_status`'s home (a `jira_push` column is simplest). |
| R-C3 | The adapter contract in `integration-resilience` is event-driven, and push (user-initiated) and poll (scheduled) do not fit it. See resilience R-C2. | High | Depends on that fix. |
| R-C4 | The "one-way status" decision leaves conflicts undefined. A user marks the item Done in the app while Jira stays In Progress: is it flipped back at the next poll, or only on a Jira **change**? The design says "for each changed status", but the item stays Done in the app and stops being polled once terminal. | Med | State the rule and test it. |
| R-C5 | Jira issue deleted, moved to another project, or the service account loses permission: the JQL returns nothing, and the item stays `synced` forever. There is also no unlink, so a wrong push (REQ-8, one issue per item) cannot be undone. | Med | Add "link lost" handling and, if wanted, an Admin unlink. Ask the user. |
| R-C6 | The same secrets question as Slack R-C5: "token from the secret store" with write-only admin UI. | Med | One decision for both. |
| R-C7 | Atlassian lets users hide their email from the profile, which can make `user/search?query=email` miss people. REQ-12's fallback covers the failure, but it may be frequent. | Low | Log the unassigned rate (metric) so Admins can see it. |

### 6.2 UX review (flow and interaction)
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-UX1 | Pushing is one click per item. A retro usually produces five to ten items. | Med | "Push all open items" for an incident, with a summary of results. |
| R-UX2 | The admin page shows `last_poll_ok` only as a metric, so Admins cannot see that sync is stale. | Med | Show "Last successful poll 3 min ago" on the status chip. |
| R-UX3 | After a push the user sees "Pushing…", then a key. If the push stays `retrying`, they need the attempt text from the resilience indicator, not a spinner that never ends. | Med | Drive the label from the delivery state. |

### 6.3 UI review (spec level)
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-UI1 | The mapping editor holds four tables (fields, priorities, statuses, fixed fields). At 375 px, tables need a card or stacked layout, not a horizontal scroll. | Med | Add to T-14/T-29. |
| R-UI2 | The token field: after "Replace", the old "set" indicator should not flash back to empty. A masked placeholder with a "Replace" button is clearer than a blank field. | Low | Add to T-11. |

### 6.4 Test-case review
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-T1 | TC-22 asserts behavior that contradicts a decision (R-C1). | High | Invert it and add a day-7 drop case. |
| R-T2 | **Duplicate-issue hole.** TC-15 assumes that after a timed-out create, the label search finds the issue. The design itself notes the Jira search index lags (D-2). If the worker crashes after create but before saving the key, and the label is not yet searchable, a retry creates a second issue. The `jira_push` row does not help in that case. | High | Add a test with a delayed index. Possible mitigations: re-check after a short delay, or store a client-side reference in an issue property. |
| R-T3 | No test for R-C4 (app and Jira disagree), R-C5 (issue deleted or inaccessible) or R-C2 (field-name contract). | Med | Add. |
| R-T4 | TC-17 and TC-13 are sandbox E2E only. The status-mapping rules (status vs resolution vs category fallback, `reason_template`) should be covered with recorded fixtures. | Med | Add integration cases on the fake Jira. |
| R-T5 | TC-23 (owner not in Jira) does not cover hidden emails (R-C7) or multiple matches for one email. | Low | Extend. |
| R-T6 | TC-5 lists http, a non-atlassian host and an internal IP. Missing: redirects from `*.atlassian.net` to another host, and a lookalike host such as `evil-atlassian.net` or `x.atlassian.net.evil.com`. | Med | Add (SSRF). |

### 6.5 Verdict
Request doc changes before P0: R-C1 (a decision the docs contradict), R-C2 (interface mismatch) and R-T2 (a real duplication risk). The SSRF restriction, ADF escaping and token handling are well thought through.
