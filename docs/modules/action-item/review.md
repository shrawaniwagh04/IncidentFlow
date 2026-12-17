---
module: action-item
doc: review
status: draft
updated: 2026-12-17
---

# Action Item — Document Reviews

No code or UI exists yet, so `ui-review` and `ux-review` cannot inspect real components. These are design-stage reviews; re-run both skills after T-4/T-9 and T-12/T-13 are built.

## 1. Spec review
| # | Finding | Severity | Resolution |
|---|---|---|---|
| S-1 | All 16 REQs trace to FR/NFR (or are labelled design-derived) and have ≥1 design element, task and test | OK | – |
| S-2 | FR-28 lists "owner" and "due date" but not whether required; success criteria demand every item has an owner | Medium | Owner mandatory (REQ-1); due date required per Q-3 |
| S-3 | "Overdue" was undefined (timezone, status) | Medium | Defined in REQ-7 and A-4 (UTC date; Open/In progress only) |
| S-4 | Stakeholder visibility of items not stated in discovery | Low | Q-4, read-only assumed |
| S-5 | Deactivated owner leaves items without an active assignee | Medium | Q-2; flagged, not solved here (`access-control`) |
| S-6 | Archive vs open items (incident-lifecycle Q-6) | Low | Resolved in A-6/REQ-4: archive never blocks items |
| S-7 | Boundary with Jira: FR-37/38 belong to `jira-integration`, but the item must store results | Info | REQ-11/12 define the hook only |

## 2. UX review
| # | Finding | Severity | Recommendation / status |
|---|---|---|---|
| UX-1 | Follow-ups are created after the stress is over; heavy forms get skipped | High | Short inline form, description collapsed, owner suggestions from incident people (in spec) |
| UX-2 | Forcing an owner may stall creation when ownership is unclear | Medium | Owner picker suggests IC/responders; Admin or IC can reassign later (REQ-2) |
| UX-3 | Won't do silently drops work | Medium | Required reason dialog; reason shown on the item and in timeline (REQ-3) |
| UX-4 | "My items" can be cluttered by Done items | Medium | Default to active; Done via filter (REQ-6) |
| UX-5 | Overdue needs to be noticed without nagging | Low | Tab badge + "Overdue by N days"; no notifications in v1 (A-5) |
| UX-6 | Conflict on concurrent edit | Low | Show current values, re-apply (REQ-14) |
| UX-7 | "Sync failed" shown here but retry lives elsewhere | Low | Show badge and link; retry action delivered by `integration-resilience`. Avoid a dead button |

## 3. UI review (spec level)
| # | Finding | Severity | Recommendation / status |
|---|---|---|---|
| UI-1 | Status, priority and overdue must not rely on colour alone | High | Text + icon + colour; TC-39 |
| UI-2 | Mobile use for "my items" | Medium | 375 px layout, ≥ 44 px targets, TC-39 |
| UI-3 | State coverage (loading, saving, error, empty, conflict, disabled) | Medium | Listed in spec notes; T-4, T-9, T-12 |
| UI-4 | Date display ambiguity | Low | Local date with weekday; UTC rule documented (T-13) |
| UI-5 | Dialog accessibility (Won't do) | Medium | Focus trap, labelled reason field, live-region result (T-22) |

## 4. Design, plan, tasks, test review
| # | Finding | Severity | Resolution |
|---|---|---|---|
| D-1 | `applyExternalStatus` skips version check; Jira can override a user edit | Medium | Accepted (ADR-6), audited as `jira-sync`; revisit in jira-integration |
| D-2 | `sync_error` may leak credentials | Medium | Sanitisation in T-18, TC-32 |
| D-3 | External Won't do has no reason from Jira | Low | Decide default reason in T-19 (TC-34) |
| D-4 | Shares outbox/worker with `incident-lifecycle`; delay there delays P4 | Medium | Dependency recorded in plan |
| T-1 | T-9 and T-12 UI tasks near one day | Low | Split when scheduling if needed |
| TS-1 | Overdue boundary (due today) is the likeliest bug | Low | TC-20 covers with fixed clock |

## 5. Verdict
Ready for build after triaging Q-1 to Q-5 (Q-3 due-date requirement and A-1 incident ownership block P1). Highest-impact items: UX-1, UI-1, S-3 (overdue definition), D-2 (secret leakage).

## 6. Pre-implementation review (2026-12-17)
Method: spec, design, plan, tasks and test read against `requirements.md`, the decisions in `docs/CONTEXT.md` §2 and the CLAUDE.md invariants. `ui-review` and `ux-review` were applied at spec level (no UI exists). Tests were checked with the "Tests" checklist of `code-quality-review` and by tracing each REQ to its TCs. Sections 1–5 predate the decisions; this section wins on conflict.

### 6.1 Consistency with decisions and other modules
| # | Finding | Sev | Suggested fix |
|---|---|---|---|
| R-C1 | The accepted decision "deactivated-owner items are flagged" (Q-2) has **no REQ, no data or derived field, no task and no test**. It appears only in the plan risk table. | High | Add a REQ (derived `ownerInactive`), an overdue filter for Admin, T-n and a TC. |
| R-C2 | Done emits both `status_changed` and `completed`, which produces two timeline lines. See timeline R-C2. | Med | Agree one rendering rule. |
| R-C3 | The names and signatures here differ from `jira-integration`. Here: `external_key`, `external_url`, `sync_state`, `sync_error`, `applyExternalStatus(id, status, reason?)`. Jira design: `jira_issue_key`, `jira_issue_url`, `jira_last_status`, `jira_sync_state`, `applyExternalStatus(id, status, reason, source)`, and `recordSyncResult` without `syncError`. `jira_last_status` has no home here. | High | Freeze in T-19 and fix the Jira docs. Decide where `jira_last_status` lives. |
| R-C4 | `applyExternalStatus` "same rules as the status route", and the status route returns 422 for "no change". The Jira poll will legitimately repeat the current status. | Med | Specify it as a no-op that returns success, with a test. |
| R-C5 | Editing the owner (REQ-2) to an inactive user is not covered. REQ-1 requires an active owner only at create. | Med | Apply the same rule on PATCH, with a 422 test. |
| R-C6 | The owner picker suggests the IC and responders, which comes from `incident-roles`. That module is not listed in Dependencies, and the module reads the `incident` table directly. | Low | Add the dependency, with a fallback when the people API fails. |
| R-C7 | `GET /action-items/{id}/changes` is readable by Stakeholders (history includes reasons). The 2026-12-17 decision covers the incident timeline and change history. | Med | Ask whether item history counts. If yes, restrict it to Admin/Responder. |

### 6.2 UX review (flow and interaction)
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-UX1 | The "short inline form" requires owner **and** due date. After an incident people rarely know the date. | Med | Due-date presets (1 week / 2 weeks / 30 days) with one preselected, or "no default but one click". Owner stays required. |
| R-UX2 | Creating several items is the common case after a retro. | Med | Keep the form open and focused after save. Bulk push to Jira (Jira R-UX1). |
| R-UX3 | Overdue is computed on the UTC date (A-4). For a user in IST, an item due "today" flips at 05:30 local time. The plan promises UI help text, but no task has it. | Med | Add the help text to T-13's definition of done. |
| R-UX4 | A "sync failed" badge here and the retry in `integration-resilience` are two places for one fact. | Low | See resilience R-C5. |

### 6.3 UI review (spec level)
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-UI1 | A single row can carry priority, status, overdue, owner-inactive, Jira key and sync-failed. All need text and an icon, and the mobile card must not overflow at 375 px. | Med | Define the badge order and the overflow rule in T-12/T-13. |
| R-UI2 | The one-click "Done" and the keyboard path to it should announce the result in a live region, and "undo" is not offered. | Low | A 5 s undo snackbar is a quick win (reopen is allowed anyway). |

### 6.4 Test-case review
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-T1 | No test for the accepted owner-inactive decision (R-C1). | High | Add. |
| R-T2 | TC-34 accepts two outcomes ("rejected, or default reason per T-19"). A test needs one. | Med | Jira REQ-11 already supplies "Closed in Jira: <resolution>". Make the interface require a reason and test that. |
| R-T3 | TC-40 injects text fields only. `sort`, `owner`, `status`, `incident` and `size` are query parameters with no whitelist or SQL-injection test, and "size above 100 is capped" (TC-19) is not specified as clamp vs 400. | Med | Add. |
| R-T4 | Overdue is tested with a fixed clock but not at the UTC midnight boundary (23:59:59 vs 00:00:00) or with a non-UTC client. | Med | Add to TC-20. |
| R-T5 | ADR-6: a Jira status can overwrite a user's edit with no version check. No test shows what happens when a user and the poll change the same item. | Med | Add an audit-trail assertion. |
| R-T6 | Missing: PATCH of a Won't do item's other fields; `completed_at` after Done → Won't do. | Low | Extend TC-9. |

### 6.5 Verdict
Request doc changes before P1: R-C1 (a decision with no coverage) and R-C3 (interface mismatch that blocks `jira-integration`). The rest can be handled in the phases noted. The data model and change-log design are clean.
