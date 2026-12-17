---
module: incident-lifecycle
doc: review
status: draft
updated: 2026-12-17
---

# Incident Lifecycle — Document Reviews

No code or UI exists yet, so `ui-review` and `ux-review` (which inspect built components/flows) cannot run. These are design-stage reviews of spec, design, plan, tasks and test. Re-run the two skills on the real UI after T-12 and T-18.

## 1. Spec review
| # | Finding | Severity | Resolution |
|---|---|---|---|
| S-1 | Every REQ is testable and traces to FR/NFR; traceability matrix in test.md covers REQ-1..16 with ≥1 task and ≥1 test | OK | – |
| S-2 | REQ-16 (concurrency) is not a discovery requirement; flagged as design-derived | Low | Kept as Should, labelled in spec |
| S-3 | Ambiguity: may Stakeholders see change reasons/history? FR-26 only promises status updates to them | Medium | Added Q-4; design currently allows all authed users to read `/changes` |
| S-4 | IC deactivated or removed while incident is active is unhandled | Medium | Added Q-5; belongs to `incident-roles`/`access-control`, but Admin fallback (A-4) covers it meanwhile |
| S-5 | Archiving a Resolved incident that has open action items | Low | Added Q-6 |
| S-6 | Priority split is sane (14 Must, 3 Should) but REQ-14/15 are cross-cutting NFRs duplicated here for traceability | Info | Kept |

## 2. UX review (flow and interaction)
| # | Finding | Severity | Recommendation / status |
|---|---|---|---|
| UX-1 | Declare under stress: ≤ 30 s needs sensible defaults and few required fields. Required are title, severity, ≥1 service; description should be optional-friendly (short) | High | Spec notes below: description may be brief; remember last-used service filter; severity pre-selected is NOT allowed (avoid under-declaring) but SEV descriptions are shown beside options |
| UX-2 | Responders cannot change severity/status, only IC/Admin (FR-8). A non-IC who notices a wrong status has no path | Medium | UI shows who the IC is and disables controls with an explanation ("Only IC or Admin can change"), not hidden. Request-change is out of scope; Q-7 |
| UX-3 | Resolve needs a summary; reopening discards friction? Resolve is a high-consequence action | Medium | Dialog with required summary and clear "Resolve" label; reopen requires no summary, reason optional |
| UX-4 | Stale-version conflict could surprise users mid-incident | Medium | UI shows "Updated by X at HH:MM" with current values and a one-click re-apply; no silent loss |
| UX-5 | Status goes backward freely (FR-7); users may misclick | Low | Status control shows current + all allowed targets, confirms only for Resolved |
| UX-6 | Reasons are optional, so history may be empty | Low | Reason field present but unobtrusive; not forced (per FR-8) |
| UX-7 | Admin-only catalog/severity pages need empty, error and duplicate-name states | Low | Added to UI notes |

## 3. UI review (visual and accessibility, spec level)
| # | Finding | Severity | Recommendation / status |
|---|---|---|---|
| UI-1 | Severity and status must not rely on colour alone (WCAG 2.1 AA) | High | Use text label + icon + colour; TC-36 checks it |
| UI-2 | Mobile: IC may act from a phone during an outage | Medium | Declare form and status/severity controls usable at 375 px; touch targets ≥ 44 px; TC-36 |
| UI-3 | State coverage not specified (loading, error, empty, saving, disabled) | Medium | Listed in UI notes; tests TC-2, 22, 36 cover key states |
| UI-4 | Timestamps shown in local time must be unambiguous | Low | Show local time with hover/tooltip UTC (REQ-14, TC-33) |
| UI-5 | Keyboard and screen reader: dialogs need focus trap and labelled fields; status changes announced via live region | Medium | Added to T-27 scope |

## 4. Design, plan, tasks, test review
| # | Finding | Severity | Resolution |
|---|---|---|---|
| D-1 | Outbox + worker adds infrastructure early; justified by REQ-13 | Info | Accepted (ADR-1) |
| D-2 | `GET /incidents/{id}/changes` visibility tied to Q-4 | Medium | Revisit when Q-4 answered |
| D-3 | ID sequence "no reuse" means gaps after failed transactions | Low | Documented in TC-6 (gaps allowed) |
| P-1 | Plan assumes one engineer; estimate is rough | Info | – |
| T-1 | Tasks T-18 is size L (> ~1 day) | Low | Split into status/severity controls, resolve/reopen dialog, edit+conflict UI when scheduling |
| TS-1 | No explicit test for a deactivated service shown on old incidents in UI | Low | Covered by TC-10 at API level; add UI assertion in E2E TC-38 |

## 5. Verdict
Spec is ready for build once Q-1 to Q-7 are triaged. Blocking before P2: A-2 (≥1 service) and Q-1. UX-1, UI-1, UI-2 are the highest-impact items and are reflected in the spec's UI/UX notes and tests.

## 6. Pre-implementation review (2026-12-17)
Method: spec, design, plan, tasks and test read against `requirements.md`, the decisions in `docs/CONTEXT.md` §2 and the CLAUDE.md invariants. `ui-review` and `ux-review` were applied at spec level (no UI exists). Tests were checked with the "Tests" checklist of `code-quality-review` and by tracing each REQ to its TCs. Sections 1–5 predate the decisions; this section wins on conflict.

### 6.1 Consistency with decisions and other modules
| # | Finding | Sev | Suggested fix |
|---|---|---|---|
| R-C1 | `tasks.md` T-12 says the declare form has "defaults (SEV, services)". The spec UI notes say severity has **no** default, so people do not under-declare. | High | Change T-12 to "no default severity". |
| R-C2 | The IC rule only requires "an active user other than the declarer". It does not require a global role of Responder/Admin. `incident-roles` REQ-2 requires that for handoff. A Stakeholder picked as IC would pass `isCommander` and could change status, which breaks "Stakeholders never write". | High | Add the eligibility rule to REQ-1, design 422 and a test. Share the rule with roles. |
| R-C3 | REQ-1 requires a description, but the UI notes say "description short and not heavily validated", and TC-2 only validates the title. | Med | Ask: is the description required or optional? |
| R-C4 | Writes on an **archived** incident are not specified here. roles and timeline reject them, action-item allows them. It is also unclear whether an archived incident can be reopened or edited. | Med | Add a rule and a test. |
| R-C5 | Other modules read `incident` directly (action-item "reads incident table", timeline header, visibility). There is no in-process `getIncident` or `incidentExists`. T-23 only publishes `isCommander`. | Med | Add a read interface to T-23. |
| R-C6 | The event payload is flat (`incidentId, publicId, actorId, at, before, after, reason`). The shared envelope is `{eventId, type, incidentId, actorId?, at, payload}`, and the outbox row has no `eventId` column. | Med | Align the schema in T-23. Consumers dedupe on `eventId`. |
| R-C7 | Stale: S-3, S-4, S-5, D-2 and the §5 verdict (Q-4 to Q-6 are resolved). The design and plan say the "stack is undecided", and T-1 says "confirm stack". Open: Q-3 and Q-7 remain unconfirmed. | Low | Refresh the wording. |

### 6.2 UX review (flow and interaction)
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-UX1 | The declarer must pick someone else as IC, but nothing tells that person. There is no acceptance step (roles Q-3) and no in-app notification, so the Slack invite is the only signal. The declarer then has no role on the incident (neither IC nor responder). | High | Ask the user: (a) in-app "You are IC of INC-n" surface; (b) auto-add the declarer as a responder; (c) raise "Commanded by me" (visibility REQ-16) from Could to Should. |
| R-UX2 | A double-click, a flaky mobile network or a Slack retry can create two incidents. There is no idempotency key and no duplicate guard. | High | Disable on submit, send a client request-id, return the existing incident on a repeat. |
| R-UX3 | One `version` guards the whole incident. The IC's severity change conflicts with an Admin's unrelated title edit, and with the 10 s polling the UI version is often stale. Mid-incident 409s are expensive. | Med | Ask: have the UI refetch and auto-retry when the targeted field is unchanged, or keep the strict lock? |
| R-UX4 | No path for a non-IC who notices a wrong status (Q-7 unconfirmed). | Low | At least show the IC's name next to the disabled control, and a "copy link / mention the IC" action. |

### 6.3 UI review (spec level)
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-UI1 | Severity options carry descriptions. In a native `<select>` they truncate on 375 px. | Med | Use radio cards or a listbox with wrapped text. |
| R-UI2 | Rows in the catalog tables (inactive services, duplicate-name errors) need text states, not greyed-out styling only. | Low | Add "Inactive" text and an icon. |
| R-UI3 | The resolve dialog and the stale-write banner must return focus and announce the result (already in T-27, but not in the T-18 acceptance). | Low | Move into T-18's definition of done. |

### 6.4 Test-case review
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-T1 | The headline decision "IC ≠ declarer" has only a positive test (TC-1). Missing: IC = declarer → 422; IC inactive or unknown → 422; IC is a Stakeholder → 422 (R-C2); `commanderId` missing → 400. | High | Add 4 P1 rows. |
| R-T2 | TC-3 expects "400/422". Tests must have one expected result. | Med | The spec says field error 400, the design says 422. Pick one. |
| R-T3 | Not covered: the Stakeholder's `GET /changes` is 403 (only via the matrix, and the design matrix row says "Read: all"); writes on archived incidents (R-C4); double submit (R-UX2); severity and status changes sharing one `version`. | Med | Add explicit rows. |
| R-T4 | TC-35 (declare ≤ 30 s, one screen) is the NFR-8 acceptance but is Manual P2. | Low | Add an automated P1 check: a field count and one click path. |
| R-T5 | Audit `before`/`after` for `edit` of `serviceIds`: no test shows the service list diff. | Low | Add to TC-19. |

### 6.5 Verdict
Request changes to the docs before P2 (declare): R-C1, R-C2, R-T1 and R-UX2 are cheap to fix now and expensive later. R-UX1 needs a user decision. The outbox, audit and optimistic-lock design is solid.
