---
module: access-control
doc: test
status: draft
updated: 2026-12-17
---

# Access Control — Test

## Strategy
- **Unit:** guard decision logic, last-admin rule, adapter claim validation.
- **Integration:** API + test DB; test IdP (mock OIDC/SAML provider or tenant) for the full redirect flow.
- **E2E:** sign in via test IdP, admin invite/role/deactivate with a second browser session.
- **Security:** CSRF, replayed state/nonce, cookie flags, log inspection, rate limit.
- **Manual:** screen reader, mobile, IdP-down drill.
- **Data:** users — Admin A1, Admin A2, Responder R, Stakeholder S, invited-pending P, deactivated D; one valid IdP account not invited.
- **Environments:** CI with mock IdP; staging with real test IdP tenant.

## Test cases
| TC | REQ | Scenario | Steps | Expected | Type | Pri |
|---|---|---|---|---|---|---|
| TC-1 | 1,3 | Invited user signs in | Complete SSO as P | Session created, status active, `idp_subject` stored | E2E | P1 |
| TC-2 | 1 | No local password path | Search routes/forms for password fields; POST credentials | No such route/field; 404 | Integration | P1 |
| TC-3 | 3 | Uninvited IdP user | Complete SSO as unknown email | 403 generic denial, no session, `login_denied` audited | Integration | P1 |
| TC-4 | 3,7 | Deactivated user signs in | Complete SSO as D | Denied, no session | Integration | P1 |
| TC-5 | 3 | Unverified IdP email | IdP returns `email_verified=false` | Denied | Unit | P1 |
| TC-6 | 14 | Tampered/replayed state, nonce, expired assertion | Replay callback | Rejected, audited, no session | Security | P1 |
| TC-7 | 3 | Email changed at IdP after first login | Same subject, new email | Still matched by subject | Integration | P2 |
| TC-8 | 2 | Session cookie flags | Inspect Set-Cookie | Secure, HttpOnly, SameSite set; token not in DB in clear | Security | P1 |
| TC-9 | 2 | Idle and absolute expiry | Advance clock past each | 401 afterwards | Integration | P1 |
| TC-10 | 2 | Logout | POST /auth/logout then reuse cookie | 401; `logout` audited | Integration | P1 |
| TC-11 | 5 | Invite user | Admin POST /users | 201 pending user, `invited` audit, event, invite email sent to the invitee (test adapter) | Integration | P1 |
| TC-12 | 5 | Duplicate invite, case differs | POST `A@x.com` after `a@x.com` | 409 | Integration | P1 |
| TC-13 | 5,4 | Invalid email / role | POST bad values | 400 with field errors | Integration | P2 |
| TC-14 | 6 | Role change applies immediately | Admin changes R→Stakeholder while R has session | R's next write is 403 | Integration | P1 |
| TC-15 | 8 | Demote last active Admin | Only A1 active, demote A1 | 422, no change | Integration | P1 |
| TC-16 | 8 | Deactivate last active Admin; concurrent demotion of A1 and A2 | Run in parallel | At least one Admin remains; one request fails | Integration | P1 |
| TC-17 | 7 | Deactivate revokes sessions | Deactivate R with active session | R's next request 401; sessions revoked in same transaction | Integration | P1 |
| TC-18 | 7,10 | Deactivated user stays resolvable | `getUser(D.id)` | Returns name and status deactivated | Unit | P1 |
| TC-19 | 7 | Reactivate | PATCH status active | D can sign in again | Integration | P2 |
| TC-20 | 6,7 | Stale version on PATCH | Two Admins patch same version | 200 then 409 | Integration | P2 |
| TC-21 | 4,9 | Permission matrix | Every route × Admin/Responder/Stakeholder/anonymous | Matches design matrix | Integration | P1 |
| TC-22 | 9 | Deny by default | Register a route without rule | Request rejected; route-coverage test fails build | Unit | P1 |
| TC-23 | 9 | 401 vs 403 | No cookie vs wrong role | 401 vs 403 | Integration | P1 |
| TC-24 | 10 | Identity interface | Call `getCurrentUser`, `requireRole`, `lookupUsers(activeOnly)` | Correct data; lookup excludes deactivated when asked, minimal fields only | Unit | P1 |
| TC-25 | 11 | Client-supplied actor ignored | POST body with `actorId` of another user | Actor is the session user | Integration | P1 |
| TC-26 | 12 | Audit completeness | Perform each auth/admin event | One audit row each with actor, UTC time, before/after | Integration | P1 |
| TC-27 | 12 | Audit immutability | UPDATE/DELETE on `auth_audit` via app role | Denied by DB | Integration | P1 |
| TC-28 | 13 | Secrets never exposed | Grep logs, responses, UI for client secret and cert | None found | Security | P1 |
| TC-29 | 13 | Missing secret at startup | Unset client secret | Startup fails; message does not echo values | Integration | P2 |
| TC-30 | 14 | CSRF | State-changing call without token | 403 | Security | P1 |
| TC-31 | 14 | Rate limit | 30 rapid failed callbacks | 429 after threshold | Security | P2 |
| TC-32 | 15 | Events | Invite, role change, deactivate, reactivate | Matching outbox events; consumer outage does not fail request | Integration | P2 |
| TC-33 | 17 | IdP outage | Block IdP; use existing session; try new sign-in | Existing requests 200; new sign-in shows error + retry; `login_error` audited | Integration | P2 |
| TC-34 | 16 | Admin UI flows | Search, invite, change role, deactivate with confirm, last-admin error text | Works; confirm names user; messages clear | E2E | P2 |
| TC-35 | 16,3 | Accessibility | axe + keyboard + screen reader + 375 px on login/admin | No AA violations; status/role not colour only | Manual/Auto | P2 |
| TC-36 | 9 | Performance | 200 users, load test | Guard ≤ 10 ms p95; callback ≤ 2 s p95 excl. IdP | Load | P2 |
| TC-37 | 8 | Initial Admin seed | Fresh DB with `INITIAL_ADMIN_EMAIL` | That email can sign in as Admin; second start does not duplicate | Integration | P1 |
| TC-38 | 7 | Dev stub in production | Enable stub with env=production | Startup refuses | Unit | P1 |
| TC-39 | 18 | `actAs` happy path and role parity | Principal acts as Responder, then as Stakeholder, calls declare | Responder succeeds, audit actor = user and `via` = principal; Stakeholder gets 403 | Integration | P1 |
| TC-40 | 18 | `actAs` refusals | Deactivated user; unknown user; wrong/revoked principal secret; call `/users` write route | All refused; no writes; no secret in logs | Integration | P1 |

## Traceability matrix
| REQ | Test cases | Tasks |
|---|---|---|
| REQ-1 | TC-1,2,6 | T-9, T-10, T-13 |
| REQ-2 | TC-8,9,10 | T-4, T-10, T-14 |
| REQ-3 | TC-1,3,4,5,7 | T-11, T-12, T-13 |
| REQ-4 | TC-21 | T-3, T-25 |
| REQ-5 | TC-11,12,13 | T-15, T-18 |
| REQ-6 | TC-14,20 | T-16, T-18 |
| REQ-7 | TC-4,17,18,19,38 | T-4, T-17 |
| REQ-8 | TC-15,16,37 | T-12, T-16, T-17, T-28 |
| REQ-9 | TC-21,22,23,36 | T-5, T-8, T-25, T-26 |
| REQ-10 | TC-18,24 | T-6, T-7, T-18, T-28 |
| REQ-11 | TC-25 | T-6 |
| REQ-12 | TC-26,27 | T-3, T-20 |
| REQ-13 | TC-28,29 | T-1, T-24 |
| REQ-14 | TC-6,30,31 | T-9, T-10, T-23 |
| REQ-15 | TC-32 | T-21 |
| REQ-16 | TC-34,35 | T-19, T-27 |
| REQ-17 | TC-33 | T-13, T-22 |
| REQ-18 | TC-39,40 | T-29 |

## Exit criteria
100% of P1 cases pass; ≥ 90% of P2 pass with the rest waived in writing; ≥ 85% line coverage on guard, session and user services; no open Sev1/Sev2; TC-21 and TC-22 fully green; no secret found in logs (TC-28); IdP-outage drill (TC-33) passed on staging.
