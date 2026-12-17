---
module: incident-timeline
doc: review
status: draft
updated: 2026-12-17
---

# Incident Timeline — Document Reviews

No code or UI exists yet, so these are design-stage reviews. Re-run `ui-review` and `ux-review` on the real UI after T-12, T-13 and T-18.

## 1. Spec review
| # | Finding | Severity | Resolution |
|---|---|---|---|
| S-1 | All 15 REQs testable and mapped to FR/NFR; every REQ has ≥1 design element, task and test (see test.md matrix) | OK | – |
| S-2 | Lifecycle Q-4 (stakeholder visibility) was open | High | Resolved: Stakeholders see updates only; internal timeline for Admin/Responder (spec, REQ-7) |
| S-3 | FR-19 says the detail page shows the timeline to users; conflicts with S-2 for Stakeholders | Medium | Page for Stakeholders shows updates instead of timeline; flag for `incident-visibility` |
| S-4 | FR-22 lists event sources owned by modules not yet written | Medium | Generic template (A-5) and shared event contract (T-3) |
| S-5 | Backdating floor and future skew are assumptions | Low | A-2, REQ-4; confirm with users |
| S-6 | REQ-14/15 are design-derived, not discovery requirements | Low | Marked Should |

## 2. UX review
| # | Finding | Severity | Recommendation / status |
|---|---|---|---|
| UX-1 | Under stress people type notes fast; backdate must not slow them | High | Note box is the default focus; backdate is a collapsed optional control; Enter+modifier submits |
| UX-2 | Corrections are less discoverable than "edit"; users will look for an edit button | Medium | Each entry has "Add correction" with copy explaining that history is kept |
| UX-3 | Confusion between timeline note and stakeholder update | High | Two clearly labelled areas: "Internal timeline (responders only)" and "Status updates (visible to everyone)"; post-update form shows audience and current status; confirm before posting |
| UX-4 | Status update cannot be retracted | Medium | Warn before posting; follow-up update is the fix (Q-2) |
| UX-5 | New entries while reading could shift the page | Medium | Polling adds a "N new entries" bar instead of auto-scrolling |
| UX-6 | Backdated note position surprises readers | Low | Show "recorded HH:MM" hint when `recorded_at` differs by more than 1 min |
| UX-7 | Stakeholders have no export | Low | Q-3 |

## 3. UI review (visual / accessibility)
| # | Finding | Severity | Recommendation / status |
|---|---|---|---|
| UI-1 | System, note and correction entries must be distinguishable without colour | High | Icon + label ("System", "Note", "Correction") + colour; TC-40 |
| UI-2 | Times: local display, UTC on hover; ambiguous across timezones | Medium | `<time datetime>` with UTC tooltip (NFR-10, TC-33) |
| UI-3 | Long timelines on mobile | Medium | Paginate, sticky add-note bar, 44 px targets, 375 px check |
| UI-4 | Screen readers need new-entry announcements | Medium | Polite live region for "N new entries" |
| UI-5 | State coverage: loading, empty ("No entries yet"), error, posting, 422 backdate message | Medium | Add to T-12/T-13/T-18 acceptance |
| UI-6 | Corrected originals shown with strikethrough only would rely on style | Low | Add "Corrected" label and link to the correction |

## 4. Design, plan, tasks, test review
| # | Finding | Severity | Resolution |
|---|---|---|---|
| D-1 | `incident-lifecycle` exposes `GET /incidents/{id}/changes` to all authed users, leaking reasons to Stakeholders, contradicting S-2 | High | Cross-module follow-up (not edited here): restrict to Admin/Responder and update lifecycle design D-2/Q-4 |
| D-2 | Cursor by `seq` plus order by `occurred_at` means the client must re-sort inserted backdated entries | Low | Client helper T-26 |
| D-3 | Event schema is shared across many modules | Medium | Contract tests T-3; version the schema |
| D-4 | Export is built synchronously; huge incidents may be slow | Low | Acceptable at 2 000 entries (TC-36); revisit if exceeded |
| P-1 | Plan blocked by lifecycle outbox | Medium | Fake feed in P1 |
| T-1 | T-12/T-13/T-18 are M but UI-heavy | Low | Split when scheduled |
| TS-1 | No test for correction chains (correct a correction) | Low | Add to TC-16 when scheduling |

## 5. Verdict
Ready for build after: confirming S-3 with `incident-visibility`, applying D-1 in `incident-lifecycle`, and triaging Q-1 to Q-4. Highest-impact UX/UI items: UX-3, UI-1, UX-1, all reflected in tasks and tests.

## 6. Pre-implementation review (2026-12-17)
Method: spec, design, plan, tasks and test read against `requirements.md`, the decisions in `docs/CONTEXT.md` §2 and the CLAUDE.md invariants. `ui-review` and `ux-review` were applied at spec level (no UI exists). Tests were checked with the "Tests" checklist of `code-quality-review` and by tracing each REQ to its TCs. Sections 1–5 predate the decisions; this section wins on conflict.

### 6.1 Consistency with decisions and other modules
| # | Finding | Sev | Suggested fix |
|---|---|---|---|
| R-C1 | The event names this module consumes do not match what the producers publish. action-item emits `edited`, `status_changed`, `completed` and `sync_changed`; the timeline lists only `created|status_changed|completed`, so FR-32 "action item changes appear" has no template for edits. Resilience emits `integration.sync_failed|retry_requested|recovered`; the timeline lists `sync_failed|sync_recovered`; slack emits `integration.slack.succeeded|failed`. roles' `responder_label_changed` is missing. | High | Make T-3 a single event registry (name, producer, template) that all modules cite. |
| R-C2 | Marking an action item Done emits both `status_changed` and `completed`, so the timeline would show two lines for one change. | Med | Render only one (suggest `completed` replaces `status_changed` when the new status is done). |
| R-C3 | Contract mismatches with visibility: it calls `timeline?after=<cursor>`, but this module defines `since=<seq>`. It also calls action items `/actions`, but the real path is `/action-items`. | Med | Fix in visibility T-22. |
| R-C4 | Tracking `seq` from a Postgres `bigserial` as a polling cursor is not commit-safe. A transaction that took seq 100 can commit after one that took seq 101, so a poller that already saw 101 never sees 100. TC-37 only tests backdating. | High | Poll with an overlap window (`since = maxSeq - N`, dedupe by id), or allocate `seq` under a lock. Add a concurrent-insert test. |
| R-C5 | REQ-3 says a bad event never blocks later events, but the flow says a failed insert gets no ack and is retried, and order is per incident. A persistently failing event therefore blocks everything after it for that incident. | Med | Define transient vs permanent failures; permanent or N-times-failed → dead-letter and continue. |
| R-C6 | Stale: D-1 (lifecycle `/changes`) is already Admin/Responder in lifecycle's API table. S-3 is resolved in visibility. | Low | Mark resolved. |

### 6.2 UX review (flow and interaction)
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-UX1 | Status-update race: the form shows the status as the user opened it, but the server snapshots the status at post time. If the IC changes status in between, Stakeholders read "Fix rolling out" next to a different status. | High | Send `expectedStatus`; on mismatch return 409 and ask the poster to confirm. |
| R-UX2 | Order is not specified. The timeline is "chronological" (oldest first?), the updates feed is "newest first". The "N new entries" button and the composer position depend on this. | Med | Pick one convention for both lists and document it. |
| R-UX3 | A Stakeholder on a fresh SEV1 sees an empty "No updates yet", while the internal timeline is hidden. There is no cadence reminder (Q-4 is out of scope). | Med | The empty state shows the incident's current status, severity and "last changed", and says who posts updates. |
| R-UX4 | The status update cannot be edited or retracted (Q-2 accepted). A typo is public to the whole org. | Low | Keep the confirm step (UX-3/4 above) and show a preview of exactly what Stakeholders and Slack will see. |

### 6.3 UI review (spec level)
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-UI1 | Notes can be 4,000 chars. Long entries need wrapping and a "Show more" control, with a keyboard-accessible toggle. | Low | Add to T-12. |
| R-UI2 | The Stakeholder view of the detail page has no timeline column, so the desktop two-column layout (visibility) would leave an empty column. | Low | Specify a one-column Stakeholder layout. |
| R-UI3 | The "recorded later" hint, "corrected by" link and system/note/correction labels are listed, but each needs a text alternative that reads sensibly in a list ("Note by Priya, recorded 10 minutes later"). | Low | Add acceptance text to T-12. |

### 6.4 Test-case review
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-T1 | No test for the commit-order gap (R-C4). | High | Two interleaved transactions plus a poller. |
| R-T2 | No test for a poison event (R-C5), or for "posting an update yields exactly one system entry" when the module's own event is later delivered. | Med | Add both. |
| R-T3 | `since` plus `cursor` pagination combined is untested (TC-37 and TC-36 cover them separately). | Med | Add a mixed case with backdated rows on page 2. |
| R-T4 | Correction chains (a correction of a correction), and a correction's own `occurredAt` rule, are untested (TS-1 notes the first). | Low | Extend TC-16. |
| R-T5 | TC-36 measures the timeline page read only. Export of a 2,000-entry incident is untested, and the design is synchronous. | Low | Add an export timing case. |
| R-T6 | Status-update race (R-UX1) has no test. | High | Add after the decision. |

### 6.5 Verdict
Approve with changes before P1: the event registry (R-C1/R-C2) and the cursor fix (R-C4) shape the schema and are cheap now. R-UX1 is a user-visible correctness issue. The separate-tables design for Stakeholder safety is a good decision.
