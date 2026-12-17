---
module: access-control
doc: design
status: draft
updated: 2026-12-17
---

# Access Control — Design

## Overview and boundary
**Owns:** user records and status, global role, SSO login flow, sessions, authz guard, identity interface, user/auth audit log, user events.
**Consumes:** the org's IdP (OIDC or SAML) only.
**Does not own:** per-incident roles, Slack/Jira identities, notifications.
Stack is undecided; assumes REST/JSON over a relational DB with the same outbox pattern as `incident-lifecycle`.

## Architecture
```mermaid
flowchart LR
  B[Browser] --> AUTH[Auth endpoints]
  AUTH --> ADP[IdP adapter OIDC/SAML]
  ADP --> IDP[(Org IdP)]
  AUTH --> SES[Session service]
  B --> GRD[Authz guard middleware]
  GRD --> SES
  GRD --> ID[Identity interface]
  ID --> APP[Other modules]
  ADM[User admin API] --> USR[User service]
  USR --> DB[(DB)]
  SES --> DB
  USR --> OUT[(Outbox)]
```
- **IdP adapter:** hides OIDC vs SAML; returns `{subject, email, emailVerified, name}`. Chosen by config (Q-1).
- **User service:** invite (creates the pending user, then queues an invite email via an email-sender adapter; provider such as AWS SES not yet chosen; a send failure never rolls back or fails the invite), role change, deactivate, last-admin rule, optimistic locking.
- **Session service:** create/validate/revoke; revocation checks user status on every request so deactivation is immediate.
- **Authz guard:** route table `route → allowed roles`; unmapped route is rejected (deny by default).

## Data model
**user**: `id`, `email` (unique, case-insensitive), `display_name`, `role` (admin|responder|stakeholder), `status` (invited|active|deactivated), `idp_subject` (nullable, unique when set), `invited_by`, `created_at`, `last_login_at`, `version`, `updated_at`. No DELETE grant (users are referenced by incidents, NFR-12).
**session**: `id_hash` (PK, hash of token), `user_id`, `created_at`, `last_seen_at`, `expires_at`, `revoked_at`. Index on `user_id`.
**auth_audit** (append-only): `id`, `at` (UTC), `actor_id` (nullable for failed login), `subject_email`, `type` (login_success | login_denied | login_error | logout | invited | role_changed | deactivated | reactivated | session_revoked), `before`, `after`, `detail` (no secrets). DB role has INSERT/SELECT only.
**outbox**: shared pattern: `id`, `event_type`, `payload`, `created_at`, `delivered_at`, `attempts`.
Secrets (IdP client secret, SAML cert/key) are **not** stored in the DB; read from env/secret store.

## API / interfaces
Errors: 400, 401, 403, 404, 409 (duplicate email / stale version), 422 (last-admin rule).
| Method & path | Roles | Notes |
|---|---|---|
| `GET /auth/login` | public | starts SSO; sets `state`/`nonce` |
| `GET|POST /auth/callback` | public | validates response, matches invited user, creates session |
| `POST /auth/logout` | any authed | revokes session |
| `GET /me` | any authed | `{id,email,displayName,role}` |
| `GET /users?q=&role=&status=` | Admin | paged list |
| `POST /users` | Admin | `{email, role, displayName?}` → pending user; sends an invite email |
| `PATCH /users/{id}` | Admin | `{version, role?, status?}` (status `active`/`deactivated`) |
| `GET /users/lookup?q=&activeOnly=` | any authed | minimal fields `{id, displayName, email}` for pickers |
| `GET /users/{id}` | any authed | minimal public profile (also deactivated) |
| `GET /users/audit` | Admin | filter by user/type |
| `GET /health` | public | app health only |
State-changing routes require CSRF token (REQ-14). Auth routes are rate-limited per IP/email.

**In-process interface for modules:** `getCurrentUser`, `requireRole`, `getUser`, `lookupUsers`, `actAs` (see spec). Modules must not read the `user` table directly; they get ids and call `getUser`.

**Service principals / `actAs` (REQ-18):** table `service_principal(id, name, secret_ref, active)`; the secret value lives in the secret store, never in the DB or logs. A principal authenticates with its credential, then calls `actAs(principalId, userId)` which returns a request context `{user, role, via}` after checking the user is active. The guard then treats it exactly like a session of that user (same role checks, same audit actor) and records `via`. Principals cannot call `/users*` write routes or `/service-principals`, and have no role of their own. Chosen over impersonation tokens or an elevated service role so there is one enforcement point (ADR-5 in `slack-integration`).

## Key flows
**Sign-in:** `/auth/login` → redirect to IdP with `state`+`nonce` → callback → adapter validates signature/audience/nonce and `emailVerified` → look up user by `idp_subject`, else by email → not found or `deactivated` → audit `login_denied`, 403 page, no session → found: set `idp_subject`, status `active` if invited, `last_login_at`, create session, audit `login_success`. IdP error/timeout → audit `login_error`, friendly page with retry (REQ-17).
**Per request:** guard reads cookie → session valid (not expired/revoked) and user `active` → loads current role from DB (never from the cookie) → route rule check → handler gets `actor`.
**Role change/deactivate:** admin → load user (version) → last-admin check (count active admins in the same transaction, row lock) → update + audit + outbox → for deactivate also revoke all sessions in same transaction.
**Failure paths:** stale version → 409; last admin → 422; duplicate email on invite → 409; outbox consumer down → change still succeeds.

## Events produced
`user.invited`, `user.role_changed`, `user.deactivated`, `user.reactivated` with `userId, actorId, at, before, after`. Consumed: none.

## Security and permissions
| Action | Admin | Responder | Stakeholder | Anonymous |
|---|---|---|---|---|
| Sign in / out | ✔ | ✔ | ✔ | login only |
| `GET /me`, lookup, profile | ✔ | ✔ | ✔ | ✘ |
| Invite, role change, (de)activate, list, audit | ✔ | ✘ | ✘ | ✘ |
Session cookie: Secure, HttpOnly, SameSite=Lax, random 256-bit token stored hashed. Role read from DB per request so changes apply immediately (REQ-6). Generic denial message avoids confirming which emails are invited. Secrets never logged; log scrubber on auth routes (REQ-13). TLS enforced; HSTS.

## Error handling and observability
Uniform error body `{code, message, fields?}`. Structured logs for auth events with user id/email hash, outcome and latency (no tokens, assertions or secrets). Metrics: login success/denied/error rate, session count, guard latency p95, IdP call latency/failure rate; alert on IdP error spike and on zero active admins.

## Alternatives and decisions
- **ADR-1 Server sessions vs JWT:** JWT cannot be revoked instantly on deactivation (REQ-7). Chose server-side sessions with per-request user check.
- **ADR-2 Role from DB per request vs in token:** costs one lookup (cached with short TTL ≤ 5 s invalidated on change) but guarantees REQ-6.
- **ADR-3 Invite-only vs JIT provisioning:** JIT would grant access to anyone at the IdP; chose invite-only (A-2).
- **ADR-4 Protocol-neutral adapter:** Q-1 is open; adapter interface lets OIDC or SAML ship without touching the rest.
- **ADR-5 Match by IdP subject after first login:** email can change at the IdP; subject is stable.
- **ADR-6 Deny-by-default route table:** forces every new route (any module) to declare roles; tested by TC-26.

## Requirement mapping
| REQ | Design element |
|---|---|
| REQ-1 | IdP adapter, `/auth/login`, `/auth/callback`; no password fields |
| REQ-2 | session table/service, cookie settings, `/auth/logout` |
| REQ-3 | sign-in flow user match + status check, `login_denied` |
| REQ-4 | `user.role` enum, permission matrix |
| REQ-5 | `POST /users`, unique email index |
| REQ-6 | `PATCH /users/{id}`, role read per request |
| REQ-7 | status field, session revocation in same transaction |
| REQ-8 | last-admin check with lock in user service |
| REQ-9 | authz guard route table, deny by default |
| REQ-10 | identity interface, `/users/lookup`, `/users/{id}` |
| REQ-11 | guard injects `actor` from session; request body actor ignored |
| REQ-12 | auth_audit append-only |
| REQ-13 | secrets via env/secret store, log scrubber |
| REQ-14 | cookie flags, CSRF, state/nonce, rate limit |
| REQ-15 | outbox + events |
| REQ-16 | Admin UI over `/users` endpoints |
| REQ-17 | session independence from IdP, login_error page, metrics |
| REQ-18 | `service_principal` table, `actAs`, guard `via` audit, blocked user-admin routes |

## Deviations (recorded during build, 2026-12-17)
- Routes are mounted under `/api` (the frontend dev proxy forwards `/api`); `/health` stays at the root.
- `GET|POST /auth/callback` is GET only (Google OIDC redirects with GET).
- Single generic denial for not-invited, deactivated, unverified and subject-mismatch users (user decision, review R-C2); the reason is only in `auth_audit.detail`.
- Added `getUsers(ids)` to the interface (review R-C4) and a validated `returnTo` on `/auth/login` (R-UX2).
- Role is read from the DB on every request; no role cache in v1 (review R-C6).
- Table `outbox` is named `access_control_outbox` to avoid clashing with the lifecycle outbox. `user.invite_email_status` (sent|failed) and `auth_audit.via` were added; `auth_audit` types gained `principal_denied`.
- Append-only/no-delete are enforced by DB triggers (work for any DB role) instead of role grants.
- `user.version` only changes on role/status/name edits, so a routine sign-in does not cause a 409 for an Admin editing that user.
- Login state/nonce/PKCE verifier live in a short-lived HMAC-signed cookie (needs `COOKIE_SECRET`).
- Invite email uses an email-sender adapter with only console and in-memory senders; the provider is still open. No "resend invite" yet (review R-UX1).
- Auth rate limit is per IP only (design says IP/email).
