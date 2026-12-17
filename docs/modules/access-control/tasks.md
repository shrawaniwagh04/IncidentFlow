---
module: access-control
doc: tasks
status: draft
updated: 2026-12-17
---

# Access Control — Tasks

Format: `T-n title (REQs) [size] [depends]`. Paths indicative until the stack is chosen.

## P0 Foundations
- [x] T-1 Create project skeleton/config loader reading secrets from env/secret store (REQ-13) [S] — done when missing secrets fail startup with a non-leaking message
- [ ] T-2 Migration tooling and test DB fixture (REQ-12) [S] [depends: T-1]

## P1 Guard + identity
- [ ] T-3 Migration: `user`, `session`, `auth_audit` with email unique index, no DELETE grants (REQ-4, REQ-7, REQ-12) [M] [depends: T-2]
- [x] T-4 Session service: create, validate (expiry, revoked, user active), revoke, revoke-all (REQ-2, REQ-7) [M] [depends: T-3]
- [x] T-5 Authz guard middleware with route→roles table, deny by default, 401/403 (REQ-9) [M] [depends: T-4]
- [x] T-6 Identity interface: `getCurrentUser`, `requireRole`, `getUser`, `lookupUsers`; actor injection, ignore client actor (REQ-10, REQ-11) [M] [depends: T-5]
- [x] T-7 Dev identity stub for local/CI, refused when env = production (REQ-10) [S] [depends: T-6]
- [x] T-8 Route-coverage test that fails if any route lacks a guard rule (REQ-9) [S] [depends: T-5]

## P2 SSO sign-in
- [ ] T-9 IdP adapter interface + chosen implementation (OIDC or SAML) incl. state/nonce/signature checks (REQ-1, REQ-14) [L] [depends: T-4] — split into protocol handshake and validation when scheduling; blocked by Q-1
- [x] T-10 `/auth/login`, `/auth/callback`, `/auth/logout` with session cookie flags (REQ-1, REQ-2, REQ-14) [M] [depends: T-9]
- [x] T-11 Sign-in matching: subject then email, invited→active, deny not-invited/deactivated, audit (REQ-3, REQ-12) [M] [depends: T-10]
- [x] T-12 Seed initial Admin from config (REQ-3, REQ-8) [S] [depends: T-11]
- [x] T-13 UI: login page, denied/deactivated/IdP-error pages (REQ-1, REQ-3, REQ-17) [M] [depends: T-11]
- [x] T-14 `GET /me` and header user menu with sign out (REQ-2, REQ-10) [S] [depends: T-10]

## P3 User admin
- [x] T-15 User service: invite with duplicate check, plus invite email via sender adapter (provider TBD) (REQ-5) [S] [depends: T-3]
- [x] T-16 User service: role change with optimistic lock and last-admin rule (REQ-6, REQ-8) [M] [depends: T-15]
- [x] T-17 User service: deactivate/reactivate with session revocation in same transaction (REQ-7, REQ-8) [M] [depends: T-16, T-4]
- [x] T-18 API: `/users` list/search, `POST /users`, `PATCH /users/{id}`, `/users/lookup`, `/users/{id}` (REQ-5–7, REQ-10) [M] [depends: T-17, T-6]
- [x] T-19 UI: admin user list with filters, invite form, role change, deactivate/reactivate with confirms (REQ-16) [L] [depends: T-18] — split list/search, invite, actions

## P4 Audit, events, resilience
- [x] T-20 Auth/user audit writes for all event types and `GET /users/audit` (REQ-12) [M] [depends: T-17]
- [x] T-21 Outbox + worker for user events (REQ-15) [M] [depends: T-17]
- [ ] T-22 IdP failure handling: timeouts, login_error, sessions unaffected; metrics (REQ-17) [S] [depends: T-10]

- [x] T-29 Add `service_principal` table and `actAs(principalId, userId)` with `via` audit; block user-admin routes for principals (REQ-18) [M] [depends: T-18] — done when Slack stub can act as an active user and is refused for deactivated users

## P5 Hardening
- [ ] T-23 CSRF protection, rate limiting on auth routes, security headers/HSTS (REQ-14) [M] [depends: T-10]
- [x] T-24 Log scrubber and secret-exposure tests (REQ-13) [S] [depends: T-10]
- [x] T-25 Permission-matrix test suite for all routes × roles (REQ-4, REQ-9) [M] [depends: T-18]
- [ ] T-26 Perf test: guard ≤ 10 ms p95, callback ≤ 2 s p95 (REQ-9) [S] [depends: T-18]
- [ ] T-27 Accessibility pass on login and admin pages, 375 px (REQ-16, REQ-3) [M] [depends: T-19, T-13]
- [x] T-28 Docs: interface reference for modules, IdP setup guide, break-glass runbook (REQ-10, REQ-8) [S] [depends: T-21]
