---
module: access-control
doc: review
status: draft
updated: 2026-12-17
---

# Access Control — Document Reviews

No code or UI exists yet, so these are design-stage reviews of the docs. Re-run `ui-review` and `ux-review` on the real login and admin pages after T-13 and T-19.

## 1. Spec review
| # | Finding | Severity | Resolution |
|---|---|---|---|
| S-1 | All REQs testable and traced to FR/NFR; matrix covers REQ-1..17 with ≥1 task and test | OK | – |
| S-2 | REQ-8 (last admin) and REQ-17 (IdP outage) are design-derived, not in discovery | Low | Labelled design-derived/Should |
| S-3 | Invite semantics unclear: is an email sent? | Medium | Q-2; A-4 assumes pending record only |
| S-4 | IdP and protocol unknown (discovery Q1) | High | Q-1; adapter keeps design neutral; blocks T-9 |
| S-5 | Session lifetime unspecified | Low | Q-3 with assumed defaults |
| S-6 | Per-incident IC deliberately absent; boundary stated | OK | – |

## 2. UX review
| # | Finding | Severity | Status |
|---|---|---|---|
| UX-1 | An uninvited user who signs in via SSO gets a dead end | High | Denial page says what to do ("ask an Admin") and names no one's account details; generic wording avoids enumeration (UI notes) |
| UX-2 | Admin could lock themselves out by self-demotion/deactivation | High | Last-admin rule plus explanatory error (REQ-8) |
| UX-3 | Destructive actions (deactivate, demote) are easy to misclick | Medium | Confirm dialogs naming the user |
| UX-4 | Users do not know why a write suddenly fails after a role change | Medium | 403 message states "your role is Stakeholder (read-only)"; role visible in user menu |
| UX-5 | IdP outage during an incident would block new sign-ins | Medium | Clear error + retry; existing sessions unaffected (REQ-17) |
| UX-6 | Invite flow has no way to see "pending" users who never signed in | Low | Status column and filter `invited` |

## 3. UI review
| # | Finding | Severity | Status |
|---|---|---|---|
| UI-1 | Role/status must not rely on colour alone | High | Text + icon + colour; TC-35 |
| UI-2 | Admin table on mobile | Medium | Responsive layout at 375 px, 44 px targets; TC-35 |
| UI-3 | State coverage (loading, empty, error, saving, disabled, duplicate email, stale version) | Medium | Listed in spec notes; TC-13, 20, 34 |
| UI-4 | Dialog accessibility (focus trap, labelled inputs, announcements) | Medium | In T-27 scope |
| UI-5 | Last sign-in times unambiguous | Low | Local time, UTC on hover |

## 4. Design, plan, tasks, test review
| # | Finding | Severity | Resolution |
|---|---|---|---|
| D-1 | Per-request DB role lookup is a small cost; justified by immediate revocation | Info | Short-TTL cache invalidated on change (ADR-2) |
| D-2 | `/users/lookup` exposes emails to all authed users | Medium | Needed for pickers in an internal tool; revisit if privacy requires display-name only (Q-6) |
| D-3 | Lockout risk if IdP misconfigured | Medium | Seeded Admin + break-glass runbook (T-12, T-28) |
| P-1 | Estimate depends on IdP complexity | Info | Re-estimate after Q-1 |
| T-1 | T-9 and T-19 are size L | Low | Split when scheduled (noted in tasks) |
| TS-1 | No test for IdP groups/role mapping | Info | Out of scope (Q-4) |

## 5. Verdict
Ready to build once Q-1 (IdP/protocol) is answered; P0–P1 can start now using the dev stub. Highest-impact items: UX-1, UX-2, UI-1, D-3.

## 6. Pre-implementation review (2026-12-17)
Method: spec, design, plan, tasks and test read against `requirements.md`, the decisions in `docs/CONTEXT.md` §2 and the CLAUDE.md invariants. `ui-review` and `ux-review` were applied at spec level, because no UI exists. The test cases were checked against the "Tests" checklist of `code-quality-review` (no dedicated test-review skill exists) and by tracing each REQ to its TCs. Sections 1–5 were written before the decisions in CONTEXT §2; where they disagree, this section wins.

### 6.1 Consistency with decisions and other modules
| # | Finding | Sev | Suggested fix |
|---|---|---|---|
| R-C1 | Stale: S-3, S-4 and the §5 verdict say Q-1 (IdP) and Q-2 (invite email) block the build. Both are decided (Google OIDC; app sends invite emails). `design.md` still says "Stack is undecided" and ADR-4 says "Q-1 is open". | Med | Update the wording; T-9 is no longer blocked by the IdP choice. |
| R-C2 | The spec UI notes require "distinct, actionable messages" for denied vs deactivated users. REQ-3, the NFRs and the design require one generic denial that does not reveal which emails are invited. | High | Pick one. Suggest generic text for both, plus an Admin-only reason in `auth_audit`. Ask the user. |
| R-C3 | The email provider for invites is still open (CONTEXT §6), but T-15 and TC-11 need it. integration-resilience Q-3 already chose AWS SES for admin alerts. | Med | Ask whether invites also use SES. |
| R-C4 | The interface has `getUser(id)` and `lookupUsers(query)` only. `incident-roles` design relies on `getUsers(ids)`, and the dashboard needs IC names for up to 100 rows. Modules may not read the `user` table, so this means either N+1 calls or a boundary violation. | Med | Add batch `getUsers(ids)` to the interface (REQ-10, T-6, TC-24). |
| R-C5 | The plan risk table cites TC-31 for the log scrubber. That test is TC-28 (TC-31 is the rate limit). | Low | Fix the reference. |
| R-C6 | ADR-2 allows the role cache to be stale for up to 5 s, "invalidated on change". With more than one app instance, invalidation does not cross processes, and this contradicts REQ-6 ("next request"). | Med | State single-instance in-process invalidation, or no cache in v1. Add a test. |

### 6.2 UX review (flow and interaction)
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-UX1 | Invite dead-end: the email send may fail without failing the invite, and the Admin cannot see that. There is no resend, no invite expiry and no revoke. | High | Show "email not sent" on the pending row and add "Resend invite". Needs a decision on expiry. |
| R-UX2 | No return-to URL after SSO. Slack links open `INC-n` for users who are not signed in, and after login they should land on that incident, not the home page. | Med | Add a validated, same-origin `returnTo` on `/auth/login` (open-redirect test). |
| R-UX3 | An 8 h idle / 24 h absolute session can expire mid-incident or mid-note, and a 401 loses the draft. | Med | The UI keeps drafts and shows "Session expired, sign in to continue". Warn before the absolute expiry. |
| R-UX4 | No one owns the app shell: nav, header user menu (only T-14), 403/404 pages, the Admin menu. | Med | See the cross-module summary X-7. |

### 6.3 UI review (spec level)
No new blockers. §3 UI-1..UI-5 stand. Added:
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-UI1 | The user table has three statuses (invited, active, deactivated) and three roles, which makes six badge combinations. Each needs text and an icon, and the row actions must differ (invited: Resend; deactivated: Reactivate). | Low | List the per-status action set in T-19. |
| R-UI2 | The role-change and deactivate dialogs need focus return to the triggering row after close, and an announcement of the result. | Low | Add to T-27. |

### 6.4 Test-case review
| # | Finding | Sev | Recommendation |
|---|---|---|---|
| R-T1 | Design says an email send failure never rolls back the invite, but there is no test. TC-11 covers only the happy path. | High | Add: sender fails → 201, user pending, failure recorded and visible. |
| R-T2 | Enumeration resistance (R-C2) is untested: same body and similar timing for uninvited vs deactivated. | Med | Extend TC-3/TC-4. |
| R-T3 | Not covered: reactivated user who already has an `idp_subject`; invite for an email that is currently deactivated; two concurrent invites of one email (unique index); `returnTo` open redirect. | Med | Add as P2 integration cases. |
| R-T4 | TC-6 packs three attacks into one case (state, nonce, expiry). One failure hides the others. | Low | Split into three rows. |
| R-T5 | TC-35 (a11y) is P2 while NFR-8 says WCAG 2.1 AA for the login page, which is in every user's path. | Low | Make the login-page axe check P1. |
| R-T6 | The REQ-6 cache window (R-C6) has no test. | Med | Two-instance test, or a test that the cache is disabled. |

### 6.5 Verdict
Request changes to the docs before P1: R-C2 and R-T1 are the blockers, and R-C4 is needed by three other modules. Everything else can be fixed in parallel with P0. The module is otherwise strong: the traceability is complete, the security tests are thorough, and the guard and `actAs` design is sound.
