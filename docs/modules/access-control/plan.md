---
module: access-control
doc: plan
status: draft
updated: 2026-12-17
---

# Access Control — Plan

## Approach
Deliver the guard and identity interface first (every other module needs it), with a dev identity stub, then real SSO, then user administration, then hardening. Because the IdP is unknown (Q-1), build behind an adapter and start with whichever protocol the org confirms; the dev stub lets other modules proceed in parallel.

## Phases
| Phase | Goal | Exit criteria |
|---|---|---|
| P0 Foundations | Project skeleton shared with other modules, migrations, test harness, secret-loading config | CI green; config reads secrets from env |
| P1 Guard + identity | User/session tables, guard with deny-by-default, identity interface, dev stub | REQ-4, 9, 10, 11 tests pass; other modules can import the interface |
| P2 SSO sign-in | IdP adapter (OIDC or SAML), login/callback/logout, sessions, invite-only match | REQ-1, 2, 3, 13 pass against a test IdP |
| P3 User admin | Invite, role change, deactivate/reactivate, last-admin rule, admin UI | REQ-5–8, 16 pass; revocation is immediate |
| P4 Audit, events, resilience | Auth audit, outbox events, IdP-outage behaviour | REQ-12, 15, 17 pass |
| P5 Hardening | CSRF, rate limiting, headers, permission matrix, a11y, perf | REQ-14 and NFRs pass; pen-test checklist clean |

## Sequencing and dependencies
- P0 → P1 → P2 → P3 → P4 → P5. P1 unblocks `incident-lifecycle` (replaces its dev stub).
- Q-1 (IdP/protocol) must be answered before P2 starts; Admin of the IdP must register the app and provide client id/secret (A2).
- First Admin bootstrap: seeded by config (`INITIAL_ADMIN_EMAIL`) in P2 so the first sign-in is possible.

## Risks and mitigations
| Risk | Mitigation |
|---|---|
| IdP undecided or slow to provision | Adapter interface; dev stub; ask Q-1 early |
| Lockout (no Admin can sign in) | Seeded initial Admin, last-admin rule, documented break-glass runbook (DB-level) |
| Stale role/session after change | Per-request role lookup, session revocation tested (TC-14, TC-17) |
| Email mismatch between invite and IdP | Match by subject after first login; show denial reason to Admin via audit |
| Secrets leak into logs | Log scrubber + test TC-31 |
| Other modules bypass the guard | Deny-by-default route table + route-coverage test |

## Rollout
Greenfield. Deploy to staging with a test IdP tenant first, then production IdP. No data migration. Feature flag not needed; dev stub is disabled by config in non-dev environments (startup fails if stub enabled in prod).

## Definition of done
All Must requirements pass tests; permission matrix and route-coverage tests green; no secrets in logs/responses; interface documented for other modules; no open Sev1/2; reviews in `review.md` resolved; break-glass runbook written.

## Estimate (rough)
P0 1 d, P1 3 d, P2 4 d, P3 4 d, P4 2 d, P5 3 d ≈ 17 dev-days for one engineer (SSO integration time depends on IdP).
