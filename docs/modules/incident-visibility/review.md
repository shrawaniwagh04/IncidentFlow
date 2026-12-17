---
module: incident-visibility
doc: review
status: draft
updated: 2026-12-17
---

# Incident Visibility — Document Reviews

No UI or code exists yet, so these are design-stage reviews of the documents. Re-run `ui-review` and `ux-review` on the real UI after T-14 (list), T-21 (detail) and T-27 (live refresh) — also required by T-35.

## 1. Spec review
| # | Finding | Severity | Resolution |
|---|---|---|---|
| S-1 | All FR-17..FR-20 map to REQs; every REQ has ≥1 design element, task and test (see test.md matrix) | OK | – |
| S-2 | FR-17 "recent resolved" is undefined | Medium | A-2: 7 days / max 20, to be confirmed |
| S-3 | FR-19 shows the timeline to everyone vs FR-26 promising Stakeholders only status updates | Medium | Q-1, shared with lifecycle Q-4; task T-23 |
| S-4 | FR-20 "live updates or polling ≤ 15 s" — poll interval 10 s with jitter, backoff up to 60 s violates 15 s only when offline, which is signalled | Low | Documented; offline indicator (REQ-10) |
| S-5 | REQ-12/15/16 are design-derived or convenience; labelled Should/Could | Info | – |
| S-6 | Hard dependency on APIs of three unbuilt modules | Medium | Contracts listed in design; T-22 to agree them; stubs in P3 |
| S-7 | "Age" ambiguity (since declared vs last update) | Low | Q-3; show both |

## 2. UX review
| # | Finding | Severity | Recommendation / status |
|---|---|---|---|
| UX-1 | During an outage the user needs the answer in seconds | High | Dashboard top = severity counts, then active list sorted by urgency; one click to detail; no filters needed |
| UX-2 | Stakeholders mainly want the latest status | High | Detail header shows current status and the latest status update highlighted; internal timeline secondary |
| UX-3 | Live reordering under the cursor causes misclicks | High | "Apply new order" when focus/pointer in list (REQ-10, TC-26) |
| UX-4 | Silent refresh failures make data look current | High | Always-visible "Last updated hh:mm" / offline indicator (REQ-10) |
| UX-5 | Detail is dense (five areas) | Medium | Desktop two columns, mobile tabs with counts; sticky header |
| UX-6 | No-results lists feel like a dead end | Medium | Empty state with active filters shown and "Clear all"; Declare CTA only for Responder/Admin |
| UX-7 | Typing a note while updates arrive | High | Drafts preserved; no re-mounting of form regions (TC-24) |
| UX-8 | Filtering many facets on mobile | Medium | "Filters (n)" panel, removable chips, result count announced |
| UX-9 | Search by ID is the most common lookup | Medium | ID exact match prioritised; accept `123` and `INC-123` (TC-8) |
| UX-10 | Shared links (e.g. in Slack) should open the same view | Low | URL state (REQ-5, TC-13) |

## 3. UI review (visual and accessibility, spec level)
| # | Finding | Severity | Recommendation / status |
|---|---|---|---|
| UI-1 | Severity/status must not rely on colour (WCAG 1.4.1) | High | Badge = text + icon + colour; TC-36 |
| UI-2 | Live announcements can flood screen reader users | High | Single polite region, batched messages, no assertive (TC-28) |
| UI-3 | Table semantics lost on mobile cards | Medium | Cards keep headings/labels; sort available via control; TC-35 |
| UI-4 | Contrast, focus visibility, target size | Medium | ≥ 4.5:1, visible focus ring, ≥ 44 px targets (TC-34, 37) |
| UI-5 | Motion for changed-row highlight | Low | Non-animated outline under reduced motion (TC-38) |
| UI-6 | Sorting controls need state exposure | Low | `aria-sort` on headers (TC-35) |
| UI-7 | Timestamps ambiguity | Low | Local text + UTC on hover/focus; also available to keyboard users (not tooltip-only) — REQ-14, TC-39 |
| UI-8 | Zoom/reflow at 200% | Low | TC-38 |

## 4. Design, plan, tasks, test review
| # | Finding | Severity | Resolution |
|---|---|---|---|
| D-1 | Polling load at scale | Medium | ETag/304, jitter, hidden-tab pause; metric; SSE upgrade path (ADR-1) |
| D-2 | `/version` covers only lifecycle fields; other sections rely on their own endpoints | Low | Each section has its own conditional request; stated in design |
| D-3 | Indexes live on lifecycle tables owned by another module | Medium | Migration in this module (T-7); coordinate with lifecycle owner to avoid conflicts |
| D-4 | `includeArchived` for non-admin: 403 vs ignore | Low | Pick one in implementation; TC-15 allows either |
| P-1 | Estimate (~20 d) assumes owner modules' read APIs arrive on time | Info | Stubs and T-22 contract task |
| T-1 | T-21 is size L (> 1 day) | Low | Split per section when scheduling |
| TS-1 | Screen reader tests are manual only | Low | Accepted; automated axe covers structure |

## 5. Verdict
Ready to build after triaging Q-1 (stakeholder visibility) and confirming A-2 (recent-resolved window). Highest-impact items — UX-3, UX-4, UX-7, UI-1, UI-2 — are encoded in REQ-10, REQ-13 and tests TC-24 to TC-28, TC-34 to TC-36.

## 6. Pre-implementation review (2026-12-17)
Method: spec, design, plan, tasks and test read against `requirements.md`, the decisions in `docs/CONTEXT.md` §2 and the CLAUDE.md invariants. `ui-review` and `ux-review` were applied at spec level (no UI exists). Tests were checked with the "Tests" checklist of `code-quality-review` and by tracing each REQ to its TCs. Sections 1–5 predate the decisions; this section wins on conflict.

### 6.1 Consistency with decisions and other modules
| # | Finding | Sev | Suggested fix |
|---|---|---|---|
| R-C1 | "Age = time since last update" was decided, but nothing defines "update". roles handoff deliberately does not bump `version`, and notes, status updates and action items never touch `incident.updated_at`. The age and the `/version` token then follow lifecycle edits only: an incident with an active timeline looks stale, and an IC handoff may not change the token. | High | Ask the user to define "last activity". Options: lifecycle `updated_at` only; or the max of it, the last timeline entry and the last status update; handoff touches `updated_at`. |
| R-C2 | Contract mismatches with the owner modules: `timeline?after=<cursor>` (real: `since=<seq>`), `/actions` (real: `/action-items`), "each owner returns its own ETag/cursor" (people has none). | High | Resolve in T-22 before P3. |
| R-C3 | REQ-8 renders any failed section as "Couldn't load, Retry". A Stakeholder who requests `/timeline` gets 403 and would see that error. TC-31 accepts either "not shown" or "403". | Med | Role-aware: the Stakeholder page never requests timeline, people-changes or export. Pin it down in T-23 and TC-31. |
| R-C4 | The dashboard needs the IC name for up to 100 rows. Reading the `user` table breaks the boundary, and `getUser(id)` is N+1. See access-control R-C4. | Med | Batch `getUsers(ids)`. |
| R-C5 | Open details: `ic=me` vs "IC filter accepts user id only"; `pageSize` above 100 → 400 or clamp; `includeArchived` 403 vs ignore (D-4); whether a non-Admin can open an archived incident by direct link. | Low | Decide and add a test each. |
| R-C6 | T-7 adds indexes to lifecycle-owned tables. CLAUDE.md says not to edit another module's code. | Low | Ask the user: allowed as an append-only migration (D-3)? |
| R-C7 | Stale: "Stack undecided"; S-3 (resolved by decision); the §5 verdict still waits for Q-1. | Low | Refresh. |

### 6.2 UX review (flow and interaction)
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-UX1 | **No module owns the app shell**: global nav (Dashboard, Incidents, My action items, Admin pages, Declare), a persistent header, 403/404/session-expired pages, the post-login landing page and the user menu. The "Declare" call to action exists only in a dashboard empty state. | High | Ask the user where it lives (suggest a task in access-control P0 or here). Make "Declare incident" a persistent header action for Responder/Admin. |
| R-UX2 | The only in-app way for a newly named IC to find their incident is the quick filter "Commanded by me", which is Could / P3 (REQ-16, TC-41). | Med | Raise to Should (see lifecycle R-UX1). Consider a "Needs you" strip on the dashboard. |
| R-UX3 | "Age" is shown as time since last update, but the order is by severity then declared time. The list will look mis-sorted unless the declared time is also shown. This respects the decision; it only changes display. | Low | Show "declared 3 h ago" as secondary text or tooltip. |
| R-UX4 | The status of integrations (sync failed) has no slot on the detail page (REQ-7 lists the sections). | Med | Add an "Integration status" slot for Admin/Responder (resilience R-UX3). |

### 6.3 UI review (spec level)
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-UI1 | The Stakeholder detail view (no timeline) breaks the two-column desktop layout. | Low | One column: latest update first, summary, people, actions. |
| R-UI2 | Re-sort suppression ("Apply new order") needs a visible "N changes pending" bar with a text label, and a focus-safe keyboard shortcut. | Low | Add to T-27. |
| R-UI3 | The relative-age re-render every 30 s inside a table must not trigger screen-reader announcements. | Low | Mark `aria-live="off"` on those cells. |

### 6.4 Test-case review
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-T1 | TC-31 (no internal-timeline leakage to Stakeholders) is P2 and E2E only. It guards a decided access rule. | High | P1, with API assertions per endpoint: timeline, export, changes, people changes. |
| R-T2 | TC-21 only tests a status change appearing within 15 s. Handoff, a new note and a new action item are not tested (R-C1). | Med | Add one case per section. |
| R-T3 | Search: `%` and `_` LIKE wildcards, queries under 3 chars (trigram), a page beyond the last, `pageSize` 0 / 101 / non-numeric. | Med | Extend TC-11/TC-12. |
| R-T4 | TC-32 (load) should measure the DB cost of the polls themselves: 200 users × a 10 s poll is ~20 req/s of conditional requests. | Low | Add a metric assertion. |
| R-T5 | No test for a section that is slow but not failing at the same time as a local mutation. | Low | Optional. |

### 6.5 Verdict
Approve with changes before P1: R-C1 and R-C2 change the data and contracts; R-UX1 needs a decision and affects other modules. The no-disruption live-refresh rules and the per-section error isolation are well designed.
