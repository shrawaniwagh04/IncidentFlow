---
module: incident-roles
doc: review
status: draft
updated: 2026-12-17
---

# Incident Roles — Document Reviews

No code or UI exists, so these are design-stage reviews. Re-run `/ui-review` and `/ux-review` on the built people panel and handoff dialog (after T-15, T-17).

## 1. Spec review
| # | Finding | Severity | Resolution |
|---|---|---|---|
| S-1 | All 15 REQs testable; traceability covers each with ≥1 task and ≥1 test | OK | – |
| S-2 | Lifecycle Q-5 (IC deactivated) needed an answer | Medium | Resolved as REQ-8 (flag + Admin reassign); auto-reassign left as Q-2 |
| S-3 | Who may manage the responder list is not stated in FR-15 | Medium | A-1 assumes IC/Admin; confirm |
| S-4 | Fate of previous IC after handoff unspecified | Low | A-2 keeps them as responder; confirm |
| S-5 | REQ-13/14/15 are design-derived or cross-cutting | Info | Labelled Should |
| S-6 | Interface compatibility with lifecycle (`isCommander`, `commander_id` writer) | Medium | REQ-9 and design boundary decision; ownership of the column should be acknowledged in lifecycle's docs (not edited here) |

## 2. UX review
| # | Finding | Severity | Recommendation |
|---|---|---|---|
| UX-1 | Handoff is high-stakes and often done in a hurry | High | Dialog shows from → to by name, optional note, explicit confirm; no hidden side effects; previous IC remains a responder and the dialog says so |
| UX-2 | Choosing the wrong person from a long list | Medium | Searchable list of eligible users only; show name and global role; exclude current IC |
| UX-3 | Non-IC users wonder who to ask | Medium | Disabled controls with "Only the IC or an Admin can change this" and the IC named |
| UX-4 | Concurrent handoff conflict | Medium | Message "IC is now X" with option to retry |
| UX-5 | Inactive IC can be missed | High | Persistent banner for everyone; Admin gets "Reassign now" |
| UX-6 | Labels as free text can drift (Comms/comms/Communications) | Low | Suggestions plus free text; Q to add admin-defined label set later |

## 3. UI review
| # | Finding | Severity | Recommendation |
|---|---|---|---|
| UI-1 | IC must be distinguishable without colour | High | "Incident Commander" text badge plus icon |
| UI-2 | Mobile use during incidents | Medium | Panel and dialog at 375 px, ≥ 44 px targets |
| UI-3 | State coverage | Medium | loading, empty, error, saving, conflict, inactive-IC defined in spec |
| UI-4 | Accessibility | Medium | Dialog focus trap, labelled combobox, live-region announcement on IC change |
| UI-5 | Many responders | Low | Panel scrolls/collapses after ~8 entries with count |

## 4. Design, plan, tasks, test review
| # | Finding | Severity | Resolution |
|---|---|---|---|
| D-1 | Two modules touching `commander_id` | Medium | Sole-writer test (TC-21, T-21) |
| D-2 | Directory outage during write | Medium | Fail closed with 503; documented in plan risks |
| D-3 | Handoff must not bump lifecycle `version` | Low | ADR-2, TC-24 |
| T-1 | T-11 is size L | Low | Split lock/CAS, responder bookkeeping and eligibility when scheduling |
| TS-1 | No explicit test for large responder list rendering | Low | Add to E2E when UI exists |

## 5. Verdict
Ready for build once Q-1 to Q-4 and assumptions A-1, A-2 are confirmed. The highest-impact points (UX-1, UX-5, UI-1) are already reflected in the spec UI/UX notes and tests.

## 6. Pre-implementation review (2026-12-17)
Method: spec, design, plan, tasks and test read against `requirements.md`, the decisions in `docs/CONTEXT.md` §2 and the CLAUDE.md invariants. `ui-review` and `ux-review` were applied at spec level (no UI exists). Tests were checked with the "Tests" checklist of `code-quality-review` and by tracing each REQ to its TCs. Sections 1–5 predate the decisions; this section wins on conflict.

### 6.1 Consistency with decisions and other modules
| # | Finding | Sev | Suggested fix |
|---|---|---|---|
| R-C1 | Stale against the decision "IC ≠ declarer": A-5 says "Declaring user is already IC", and **TC-1** expects `GET /people` to show the declarer as IC. REQ-1 is already correct. | High | Rewrite A-5 and TC-1: the IC is the user the declarer picked. State whether the declarer appears in the list. |
| R-C2 | `GET /incidents/{id}/people/changes` is readable by all authenticated users (design table, REQ-10, TC-16). The decision says Stakeholders see no change history. | Med | Restrict it to Admin/Responder and add a 403 test. Keep `GET /people` readable (FR-16). |
| R-C3 | Timeline's consumed list has `responder_added|removed` but not `incident.responder_label_changed`. | Low | Add it (T-25 schema doc). |
| R-C4 | Handoff does not bump `incident.version` (ADR-2). Visibility's "age = time since last update" and the `/version` token are driven by lifecycle writes, so an IC handoff may not change either. | Med | Decide whether handoff touches `updated_at` (not `version`). See cross-module X-5. |
| R-C5 | Plan risk: a directory outage fails writes with 503, but the directory is in-process access-control. There is no REQ for it. | Low | Drop the risk, or turn it into a REQ with a test. |
| R-C6 | Stale: Q-1..Q-4 are accepted. The §5 verdict still waits for them. | Low | Refresh. |

### 6.2 UX review (flow and interaction)
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-UX1 | Same gap as lifecycle R-UX1: a newly named IC, or a newly added responder, gets no in-app signal. The module owns the people list, so it is the natural place for "Incidents where I am IC/responder". | High | Needs a user decision (in-app notification vs Slack-only for v1). |
| R-UX2 | Handoff away from a deactivated IC inserts the deactivated user as a responder row (A-2). The people panel then shows an inactive responder. | Med | Skip that insert when the previous IC is inactive, or show it flagged. |
| R-UX3 | When an Admin hands off an incident they do not command, the dialog should say "Acting as Admin" so the timeline entry is not a surprise to the IC. | Low | Copy only. |

### 6.3 UI review (spec level)
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-UI1 | Label chips can be 40 chars of free text. They need wrapping or truncation with a tooltip and accessible name. | Low | Specify in T-9. |
| R-UI2 | A role/IC badge in a dense list at 375 px: the IC card must stay first and not collapse into the "after ~8" scroll area (UI-5 of §3). | Low | Pin the IC card outside the collapsible list. |

### 6.4 Test-case review
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-T1 | TC-1 contradicts the decision (R-C1). | High | Rewrite. |
| R-T2 | T-20 promises "add-vs-handoff" concurrency tests but no TC exists for it. | Med | Add TC (add a responder who is being promoted to IC at the same time). |
| R-T3 | Not covered: a responder deactivated after being added (flagged `active:false`); handoff to a user who is already an active responder (their row closes); handoff from an inactive IC; a note longer than 500 (design only); label trimming and whitespace-only labels; an Admin as handoff target. | Med | Add rows (P1 for the first three). |
| R-T3b | TC-16 asserts a Stakeholder can read people. After R-C2, add the 403 on `/people/changes`. | Med | Add. |
| R-T4 | TC-21 (sole writer of `commander_id`) is a P2 unit "static check". It guards a CLAUDE.md invariant. | Low | Make it P1. |

### 6.5 Verdict
Request doc changes before P1: R-C1/R-T1 (stale against a decision) and R-C2. R-UX1 needs the user. The compare-and-set handoff design is good, and the invariants are well tested (TC-20, TC-22).
