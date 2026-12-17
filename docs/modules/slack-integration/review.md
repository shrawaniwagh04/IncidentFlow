---
module: slack-integration
doc: review
status: draft
updated: 2026-12-17
---

# Slack Integration — Document Reviews

No code or UI exists yet, so `ui-review` and `ux-review` cannot inspect built output. These are design-stage reviews; re-run both skills on the admin page (T-9) and on real Slack messages/modal (T-14, T-20).

## 1. Spec review
| # | Finding | Severity | Resolution |
|---|---|---|---|
| S-1 | REQ-1..16 are testable and each maps to design, a task and a test (matrix in test.md) | OK | – |
| S-2 | FR-40 overlaps with this module's REQ-10 | Medium | Resolved by boundary: retry, "sync failed" UI and timeline logging live in `integration-resilience`; this module only classifies errors and returns results |
| S-3 | The timeline-note and status-update contracts belong to `incident-timeline`, which doesn't exist yet | Medium | **Resolved:** contract pinned to `incident-timeline` (`POST /incidents/{publicId}/timeline/notes`, event `incident.status_update_posted`) |
| S-4 | Unclear whether channels are public or private, and whether to archive on resolve | Medium | Q-1, Q-3 |
| S-5 | Mapping by email only may leave contractors unmapped | Low | A-2; follow-up manual link UI |
| S-6 | REQ-11 comes from Slack's platform limit, not discovery | Info | Labelled as such |

## 2. UX review
| # | Finding | Severity | Recommendation / status |
|---|---|---|---|
| UX-1 | Declare from Slack must stay fast: modal limited to 4 fields, severity options show descriptions | High | In spec UI notes |
| UX-2 | Unmapped users get a dead end | High | Ephemeral message explains the email match rule and who to contact |
| UX-3 | Notification noise: every change posts to two channels | Medium | One concise message per change, threads not used in v1; watch for noise feedback (Q-6) |
| UX-4 | Users cannot tell if a message failed to reach Slack | Medium | `integration-resilience` surfaces "sync failed" in the app |
| UX-5 | Channel name must be recognisable during an incident | Low | `inc-<n>-<slug>`; summary pinned first |
| UX-6 | Admin config: replacing secrets safely | Medium | Write-only fields, "Replace" action, Test connection before save |

## 3. UI review (admin page and Slack messages, spec level)
| # | Finding | Severity | Recommendation / status |
|---|---|---|---|
| UI-1 | Status chip must not be colour-only | High | Text label + icon (Connected/Failing/Not configured) |
| UI-2 | Severity in Slack by emoji alone is inaccessible to screen readers | High | Text label always present (e.g. "SEV2"), plus fallback text |
| UI-3 | Admin page states: loading, saving, error, empty, missing-scope list | Medium | Listed in UI notes; TC-37 |
| UI-4 | Mobile Slack readability | Low | First line carries ID, SEV, status; details below |
| UI-5 | Time display in Slack | Low | Use Slack date tokens for local time |

## 4. Design, plan, tasks, test review
| # | Finding | Severity | Resolution |
|---|---|---|---|
| D-1 | On-behalf-of calls to other modules need a trusted service identity | Medium | **Resolved:** `access-control` REQ-18 / `actAs` (T-29 there); register a Slack service principal |
| D-2 | Idempotency across retry after partial success (channel created, invite failed) | Medium | Covered by link table + message log; TC-32 |
| D-3 | Mentions in user content could ping `@channel` | Medium | Escaping required; TC-14 |
| P-1 | Plan depends on lifecycle outbox and timeline API timing | Medium | Sequencing in plan; invite IC only until roles exists |
| T-1 | T-13 and T-20 are size L (> ~1 day) | Low | Split when scheduling (channel create vs invites vs summary; modal vs submit) |
| TS-1 | No real-Slack rate-limit test | Low | Fake covers classification; observe in staging |

## 5. Verdict
Ready to build after triage of Q-1 to Q-6; the on-behalf-of identity (D-1, now `access-control` T-29) and the `incident-timeline` contract (S-3, now pinned to `POST .../timeline/notes`) must be built before P3. UX-1, UX-2, UI-1 and UI-2 are the highest-impact items and are already reflected in spec and tests.

## 6. Pre-implementation review (2026-12-17)
Method: spec, design, plan, tasks and test read against `requirements.md`, the decisions in `docs/CONTEXT.md` §2 and the CLAUDE.md invariants. `ui-review` and `ux-review` were applied at spec level (no UI exists). Tests were checked with the "Tests" checklist of `code-quality-review` and by tracing each REQ to its TCs. Sections 1–5 predate the decisions; this section wins on conflict.

### 6.1 Consistency with decisions and other modules
| # | Finding | Sev | Suggested fix |
|---|---|---|---|
| R-C1 | The decision says Stakeholders do not see change history. `AnnounceChange` posts the change **reason** (and the resolution summary) to the announcement channel, which is a public channel (A-3) and the audience Stakeholders most likely read. | High | Ask the user: reasons only in the incident channel, or accept the announcement channel as responder-only. |
| R-C2 | A second dispatcher: T-12 "Event dispatcher … one job per event+handler" and T-5 "local runner stub" duplicate the dispatcher in `integration-resilience` (`subscribes` / `buildDeliveries`). | Med | Say that T-12 shrinks to the adapter methods once resilience lands, and depend on its T-4/T-5. |
| R-C3 | T-17 emits `integration.slack.succeeded|failed`. Resilience owns `integration.*` events, and the timeline listens for those names. | Med | Remove T-17. See resilience R-C4. |
| R-C4 | **Modal submit timing.** A `view_submission` must be answered within 3 s, with inline errors returned in that response. The design checks that the picked IC maps to an active app user, and then calls lifecycle, in the submit path, which can exceed 3 s. It also reports the result via `response_url`, and view submissions do not carry one by default (verify against the Slack docs). | Med | Validate from the cached mapping only inside the ack, do the rest asynchronously, and report via `chat.postEphemeral` or a DM. |
| R-C5 | REQ-1 says secrets are "read from the secret store/env" and "write-only in the UI". If they come from env, the admin cannot write them. If the UI writes them, the app needs write access to AWS Secrets Manager. The same applies to Jira REQ-1. | Med | Ask the user: env/Secrets Manager provisioned by ops (the UI only shows "configured"), or UI writes into Secrets Manager. |
| R-C6 | Stale: UX-1 says the modal has 4 fields; the spec says up to 5 (the IC picker). The §5 verdict waits for Q-1..Q-6 (all accepted). | Low | Refresh. |

### 6.2 UX review (flow and interaction)
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-UX1 | A Slack `users_select` lets the declarer pick bots, guests and unmapped people, and the error appears only after submit. | High | Use an `external_select` backed by active, mapped Responders and Admins excluding the declarer, so the IC rule is enforced by the picker. |
| R-UX2 | A user without a mapping gets an ephemeral explanation (good), but an Admin has no overview of who is unmapped. | Med | A read-only "unmapped users" list on the Slack admin page. |
| R-UX3 | `/incident note` outside an incident channel needs the full ID. | Low | Offer the user's recent incidents in an interactive picker when the ID is missing. |
| R-UX4 | The "not invited" list in the channel summary names people publicly. | Low | Keep, but say why ("no matching Slack email"). |

### 6.3 UI review (spec level)
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-UI1 | Message text uses severity as text plus emoji, and the link is a button. Plain-text fallback must also carry the link and the reason. | Low | Add to T-14. |
| R-UI2 | The admin page's "missing scopes" list and the Connected/Failing chip need an `aria-live` result after "Test connection". | Low | Add to T-26. |
| R-UI3 | Slack date tokens: the fallback text shows UTC and must say "UTC". | Low | Add to T-14. |

### 6.4 Test-case review
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-T1 | REQ-12 covers redelivered **events**. Inbound is not idempotent: Slack retries a slash command or interaction that was not acknowledged in time (`X-Slack-Retry-Num`), which can create two incidents or two notes. No test. | High | Dedupe by `trigger_id` or payload id. Add a case. |
| R-T2 | No test for the 3 s modal-submit path (R-C4). TC-30 covers the slash-command ack only. | Med | Add. |
| R-T3 | `InviteResponder` (late invite, T-16, REQ-2) has no TC at all. | Med | Add: a responder added after the channel exists is invited; an unmapped one is skipped and noted. |
| R-T4 | TC-14 covers mention injection in the title only. The same escaping applies to the reason, the message, the resolution summary and the user's name (`<@U…>`, `<!here>`, `&`, `<`, `>`, URL unfurls). | Med | Extend the case. |
| R-T5 | Mapping edge cases: a Slack guest or deactivated Slack account, two Slack users with one email, an unverified Slack email, a rename. | Med | Extend TC-9. |
| R-T6 | `/incident note` on an archived incident (timeline returns 422) must show a clear ephemeral message. | Low | Add to TC-22. |
| R-T7 | TC-29 depends on `integration-resilience`. Until it lands, the stub's behavior is not tested. | Low | Contract-test the stub. |

### 6.5 Verdict
Approve with changes. R-C1 and R-C5 need the user; R-T1 and R-C4 can be fixed in the docs now. Signature checking, `actAs` and idempotency by message log are well designed.
