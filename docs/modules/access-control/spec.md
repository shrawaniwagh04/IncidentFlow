---
module: access-control
doc: spec
status: draft
updated: 2026-12-17
---

# Access Control — Spec

## Purpose
Provides who the user is and what global role they hold. Users sign in only through the organisation's SSO, Admins manage who has access and with what role, and every other module gets the acting user and role through one stated interface.

## Problem / goal
Incident data must be visible only to authenticated internal users, writes must be attributable, and permissions must be enforced server-side. Goal: SSO-only sign-in, invite-only access, three global roles, immediate revocation on deactivation, and a small identity/authz interface that all modules reuse.

## Users / personas
- **Admin** – invites, deactivates and changes roles of users.
- **Responder / Stakeholder** – sign in, see their own identity and role.
- **Other modules** – consume identity and role (machine "users" of the interface).
- IC is a per-incident role and is **not** modelled here (owned by `incident-lifecycle` / `incident-roles`).

## Scope
**In scope:** SSO sign-in/out and sessions, user records and status, invite, role change, deactivate/reactivate, last-admin protection, authz guard and identity interface, attribution context, audit of sign-in and user admin actions, user lookup for pickers.
**Out of scope:** per-incident roles (IC, responder labels), local passwords/MFA (delegated to IdP), SCIM/automatic provisioning, API tokens for machines, Slack/Jira identity mapping, multi-tenancy.

## Requirements
| ID | Requirement | Priority | Source |
|---|---|---|---|
| REQ-1 | Users authenticate only via the org's SSO (OIDC or SAML, one configured IdP). No local password, no password reset. | Must | FR-1 |
| REQ-2 | After successful SSO the app creates a server-side session (secure, HttpOnly cookie) with idle and absolute expiry; users can sign out, which revokes the session. | Must | FR-1, NFR-7 |
| REQ-3 | Only users that an Admin has invited (matched by verified IdP email) can sign in. A valid IdP user who was never invited, or is deactivated, is denied with a clear message and no session. | Must | FR-3, FR-1 |
| REQ-4 | Each user has exactly one global role: Admin, Responder or Stakeholder. Stakeholder is read-only. | Must | FR-2 |
| REQ-5 | An Admin can invite a user by email with an initial role; an invite is a pending user that becomes active on first successful SSO sign-in, and the app sends the invitee an invite email (decided 2026-12-17). Duplicate emails are rejected (case-insensitive). | Must | FR-3 |
| REQ-6 | An Admin can change another user's role; the change takes effect on the user's next request (no stale role in a session). | Must | FR-3, NFR-5 |
| REQ-7 | An Admin can deactivate and reactivate a user. Deactivation revokes all that user's sessions immediately; the user record and everything attributed to them are retained. | Must | FR-3, NFR-12 |
| REQ-8 | The system must always keep at least one active Admin: demoting or deactivating the last active Admin is rejected. | Must | design-derived |
| REQ-9 | An authz guard enforces authentication and role on every API route server-side, deny by default (a route without an explicit rule is rejected). Failures return 401 (no/expired session) or 403 (insufficient role). | Must | NFR-5 |
| REQ-10 | Other modules obtain the acting user through a stable interface: `getCurrentUser()`, `requireRole(roles)`, `getUser(id)`, `lookupUsers(query)`; deactivated users remain resolvable by id for display. | Must | FR-2, FR-4 |
| REQ-11 | Every write request carries the authenticated actor id from the session; actor can never be supplied by the client. | Must | FR-4 |
| REQ-12 | Sign-in success/failure/denial, sign-out, invite, role change, deactivate/reactivate are written to an append-only audit log with actor, UTC time and before/after. | Must | NFR-4 |
| REQ-13 | IdP client secret / certificates come from env or secret store, are never in code, logs or API responses, and are never shown in the UI. | Must | NFR-6 |
| REQ-14 | Auth endpoints use TLS-only cookies, CSRF protection on state-changing calls, OIDC `state`/`nonce` (or SAML request-id) checks, and rate limiting. | Should | NFR-7 |
| REQ-15 | The module publishes `user.invited`, `user.role_changed`, `user.deactivated`, `user.reactivated` events after commit; consumer failure never affects the change. | Should | NFR-9 |
| REQ-16 | An Admin UI lists users (name, email, role, status, last sign-in) with search and filter, and offers invite, change role, deactivate/reactivate. | Should | FR-3 |
| REQ-17 | If the IdP is unavailable, existing valid sessions keep working; new sign-ins show a clear error and a retry. | Should | NFR-1 |
| REQ-18 | A trusted integration (service principal, e.g. `slack-integration`) can call other modules on behalf of a named active user (`actAs(userId)`). The call runs with that user's role and no extra privileges; deactivated or unknown users are refused; audit records the user as actor and the principal as `via`. Principals are registered by config/Admin, authenticate with a secret from the secret store, and can never act as a user for Admin-only user-management routes. | Must | FR-4, FR-36, NFR-5, NFR-6 |

## Scenarios and acceptance criteria
**S1 Sign in (REQ-1, 2, 3)**
- Given an invited user, when they complete SSO, then a session is created, status becomes active, and they land in the app.
- Given a valid IdP account that was not invited, when they complete SSO, then no session is created and they see "You don't have access; ask an Admin."

**S2 Invite (REQ-5)**
- Given I am Admin, when I invite `a@org.com` as Responder, then a pending user exists and an invite email is sent to `a@org.com`; inviting the same email again returns a duplicate error.

**S3 Role change (REQ-6, 8)**
- Given I am Admin, when I change Sam from Responder to Stakeholder, then Sam's next write request is 403.
- Given I am the only active Admin, when I demote myself, then it is rejected with an explanation.

**S4 Deactivate (REQ-7)**
- Given Sam has an active session, when an Admin deactivates Sam, then Sam's next request returns 401 and incidents Sam created still show Sam's name.

**S5 Guard (REQ-9, 11)**
- Given a request without a session, when it hits any API route, then 401. Given a client sends `actorId` in the body, then it is ignored.

**S7 Act on behalf of a user (REQ-18)**
- Given the Slack principal and an active Responder, when it calls `POST /incidents` with `actAs` that user, then the incident is declared with that user as declarer and the audit shows `via: slack-integration`.
- Given a deactivated user or a Stakeholder, then the call is refused (401/403) exactly as if the user had called directly.

**S6 IdP outage (REQ-17)**
- Given the IdP is down, when a signed-in user keeps working, then requests succeed; when someone signs in anew, they see an error with retry.

## UI / UX notes (from review.md)
- Login page: single "Sign in with <IdP name>" button; denied/deactivated/IdP-error states have distinct, actionable messages.
- Admin user list: role and status shown as text + icon, not colour only; destructive actions (deactivate, demote) confirm and name the user.
- Last-admin and self-demotion errors explain the rule.
- Invite form: email + role only; role descriptions beside options.
- Usable at 375 px; keyboard and screen-reader operable; local time with UTC on hover for last sign-in.

## Non-functional requirements
- **Performance:** guard adds ≤ 10 ms p95 per request (session lookup cached/indexed); sign-in callback ≤ 2 s p95 excluding IdP time.
- **Security:** REQ-13/14; session tokens stored hashed; no user enumeration beyond a generic denial message to the signing-in user; OWASP Top 10.
- **Accessibility:** WCAG 2.1 AA on login and admin pages.
- **Audit:** REQ-12 immutable.
- **Availability:** guard and session store must not depend on the IdP per request (NFR-1); only sign-in does.

## Dependencies
- External: the org's IdP (OIDC or SAML) and an admin who can register the app (A2).
- Consumed by: every module (guard + identity interface); `incident-lifecycle` uses `requireRole` and actor id; `incident-roles`, `action-item` use `lookupUsers`/`getUser`.
- Consumes nothing from other modules.

## Interface exposed to other modules
```
getCurrentUser(): { id, email, displayName, role, status }   // from session, per request
requireRole(...roles): guard, throws 401/403
getUser(id): user | null        // includes deactivated users
lookupUsers(query, {activeOnly}): user[]   // for pickers (owner, responder)
events: user.invited | user.role_changed | user.deactivated | user.reactivated
```

## Assumptions / Open questions
- A-1: Single IdP, single protocol, configured by environment (not UI).
- A-2: Invite-only; no just-in-time provisioning (unknown users are denied).
- A-3: Matching is by verified, case-insensitive IdP email; the IdP subject id is stored on first login and used thereafter.
- A-4: "Invite" creates a pending user and the app sends an invite email (decided 2026-12-17; was: email optional). The email provider (e.g. AWS SES) is not yet chosen.
- A-5: One global role per user; no role from IdP group mapping in v1.
- Q-1 (discovery Q1): Which IdP and protocol (Google, Okta, Azure AD; OIDC vs SAML)? **Resolved 2026-12-17: Google via OIDC.** Design stays protocol-neutral behind an adapter; blocks T-7/T-8 choice.
- Q-2: Should the app send invite emails, or is a pending record enough? **Resolved 2026-12-17: the app sends invite emails.**
- Q-3: Session idle/absolute lifetime (assumed 8 h idle, 24 h absolute). **Confirmed 2026-12-17.**
- Q-4: Should roles come from IdP groups later (SCIM/groups)? Out of scope now.
- Q-6: May all authenticated users see other users' emails in pickers, or display names only? (Assumed emails visible.) **Confirmed 2026-12-17: emails visible.**
- Q-5: Do Slack/Jira user mappings live here or in the integration modules? (Assumed integration modules; **this module only provides the `actAs` mechanism, REQ-18**.)
