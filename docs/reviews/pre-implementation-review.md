---
doc: cross-module review
status: draft
updated: 2026-12-17
---

# Pre-implementation review: cross-module summary

Scope: all 9 modules (spec, design, plan, tasks, test), reviewed before any code exists. Per-module findings are in section 6 of each `docs/modules/<module>/review.md`; this file holds only the issues that cross module boundaries, the decisions that need the user, and the overall verdicts. Nothing in the specs, designs or tests was changed. Method: `ui-review` and `ux-review` at spec level (no UI to render), and test cases checked with the "Tests" checklist of `code-quality-review` plus REQ→TC tracing (no dedicated test-review skill exists).

## 1. Cross-module issues (ranked)

| # | Issue | Modules | Sev |
|---|---|---|---|
| X-1 | **The chosen IC is never told.** IC ≠ declarer is decided, there is no acceptance step, and no in-app notification exists. The declarer is then neither IC nor responder. "Commanded by me" is Could/P3. | lifecycle, roles, visibility | High |
| X-2 | **No single event registry.** Producers and the timeline disagree on names (`action_item.edited`/`sync_changed` not consumed; `integration.recovered` vs `sync_recovered` vs `integration.slack.*`; `responder_label_changed` missing). Done emits two events, which makes two timeline lines. Lifecycle's payload is not the shared envelope. | timeline, action-item, resilience, slack, roles, lifecycle | High |
| X-3 | **The resilience contract cannot carry Jira.** It is event-driven, but Jira push is user-initiated and the poll is scheduled. Also: a `sync_failed` job blocks all later jobs for that incident (head-of-line), and `action_item.sync_state` has no defined writer on retry/recovery. | resilience, jira, slack, action-item | High |
| X-4 | **action-item and jira interfaces disagree** (field names, `applyExternalStatus` signature, `jira_last_status`), and Jira's docs still say the action-item interface is assumed. Same-status poll must be a no-op, not 422. | action-item, jira | High |
| X-5 | **"Age = time since last update" has no definition of "update".** Handoffs, notes, status updates and action items do not touch `incident.updated_at`, and the `/version` token is lifecycle-only. | visibility, roles, timeline, lifecycle | High |
| X-6 | **Stakeholder visibility leaks around the decision.** `people/changes` readable by all; action-item history readable by all; Slack announcement posts change reasons to a public channel; visibility TC-31 is P2 E2E only; REQ-8 would show "Couldn't load timeline" to Stakeholders on a 403. | roles, action-item, slack, visibility | High |
| X-7 | **Nobody owns the app shell**: navigation, persistent "Declare" action, 403/404/session-expired pages, post-login landing and return-to URL, Admin menu, user menu. | access-control, visibility, lifecycle | Med |
| X-8 | **Missing in-process read interfaces.** There is no batch `getUsers(ids)` (roles relies on it, the dashboard needs IC names) and no lifecycle `getIncident`/`incidentExists`. Modules currently read each other's tables. | access-control, lifecycle, action-item, visibility, roles | Med |
| X-9 | **Decisions recorded in CONTEXT but missing from the docs**: SES admin alerts (resilience), owner-inactive flag (action-item), Jira 7-day poll window (docs say the opposite), and the invite email provider (still open). | resilience, action-item, jira, access-control | High |
| X-10 | **Secrets source is ambiguous**: "from secret store/env" and "write-only in the admin UI" cannot both hold unless the app can write to AWS Secrets Manager. | slack, jira | Med |
| X-11 | **A Stakeholder can be named IC**: lifecycle checks "active user ≠ declarer" only; roles requires Responder/Admin. | lifecycle, roles | High |
| X-12 | **Timeline polling cursor is not commit-safe** (`bigserial` seq), and a poison event blocks a whole incident's stream. | timeline | High |
| X-13 | **Stale wording**: "stack undecided" in 8 docs, and every `review.md` §5 verdict predates the decisions. | all | Low |

## 2. Decisions I need from you (I did not resolve any of these)

1. **IC awareness (X-1).** Do you want an in-app "you are IC of INC-n" surface in v1, should the declarer be auto-added as a responder, and should "Commanded by me" become Should?
2. **Head-of-line (X-3).** After a delivery reaches `sync_failed`, should later deliveries for that incident still go out (out of order), or wait for a human?
3. **"Last activity" (X-5).** What counts as an update for "age": lifecycle edits only, or also handoffs, timeline entries and status updates?
4. **Slack reasons (X-6).** May change reasons be posted to the announcement channel? Does action-item history count as "change history" for Stakeholders?
5. **App shell (X-7).** Which module owns navigation, error pages and the return-to URL?
6. **Secrets (X-10).** Ops-provisioned env/Secrets Manager (the UI only shows "configured"), or the UI writes into Secrets Manager?
7. **Invites.** Is the invite email also AWS SES, and do you want resend and expiry?
8. **Denial message (access-control R-C2).** Generic for both uninvited and deactivated users, or distinct?
9. **Declare form.** Is the description required? Should writes on archived incidents be rejected in lifecycle too?
10. **Locking (lifecycle R-UX3).** Keep one `version` for the whole incident, or relax it for severity/status?
11. **Jira.** Do you want an Admin "unlink" and "push all open items"?

## 3. Verdict per module

| Module | Verdict | Must fix before build starts |
|---|---|---|
| access-control | Approve with changes | R-C2 (generic vs distinct denial), R-T1 (invite email failure), batch `getUsers` |
| incident-lifecycle | Request changes | R-C1 (T-12 severity default), R-C2 (IC eligibility), R-T1 (IC-rule tests), R-UX2 (double submit) |
| incident-roles | Request changes | R-C1/R-T1 (TC-1 and A-5 contradict a decision), R-C2 (`people/changes`) |
| incident-timeline | Approve with changes | Event registry, cursor fix, status-update race |
| action-item | Request changes | R-C1 (owner-inactive has no REQ/TC), R-C3 (Jira interface) |
| incident-visibility | Approve with changes | "Last activity" (X-5), contract paths, Stakeholder TC-31 to P1, app shell |
| integration-resilience | Request changes | Contract for push/poll, head-of-line rule, SES alerts |
| slack-integration | Approve with changes | Reasons in the announcement channel, secrets, inbound idempotency |
| jira-integration | Request changes | 7-day poll contradiction, interface names, duplicate-issue hole |

Overall: the structure is strong. Every module traces REQ → design → task → TC, the audit/outbox/optimistic-lock invariants are consistently designed and tested, and accessibility is built in. The problems are at the seams between modules and in places where a 2026-12-17 decision did not reach every doc.

## 4. Not verified

- No UI exists, so nothing was rendered, measured for contrast, or checked at 375/768/1280 px. All UI and UX findings come from the docs.
- The Slack claim in slack R-C4 (view submissions have no `response_url` by default) is from my knowledge of the Slack API and should be checked against Slack's current docs before relying on it.
- The Postgres sequence/commit-order behaviour in timeline R-C4 is standard Postgres behavior but was not run.
- I did not re-read `.claude/skills/*` build/create skills; their templates may add review requirements I did not check.
