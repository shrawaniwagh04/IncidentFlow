# Access Control: interface reference, IdP setup, break-glass runbook (T-28)

## Interface for other modules
Import from `backend/src/modules/access-control/index.ts`. Do not read the `user` table.

| Export | Use |
|---|---|
| `requireRole(...roles)` / `authenticated()` / `publicRoute()` | Route guard. Every route must have one; `listRoutes(app)` + the route-coverage test fail the build otherwise. Register routes with the guard as first handler. |
| `getCurrentUser()` | `{id,email,displayName,role,status}` of the acting user (async-local, valid inside a guarded handler). Never take the actor from the request body. |
| `getRequestContext()` | Adds `via` (service principal name or `null`) for audit rows written on behalf of a user. |
| `getUser(id)` / `getUsers(ids)` | Resolve users incl. deactivated ones. `getUsers` is the batch form (added after review R-C4). |
| `lookupUsers(q, {activeOnly})` | Picker data, minimal fields `{id,displayName,email}`. |
| `actAs(rt, principal, secret, userId)` | Used by the guard for `x-principal` + `Authorization: Bearer <secret>` + `x-act-as-user: <uuid>` requests. |
| Events | `user.invited`, `user.role_changed`, `user.deactivated`, `user.reactivated` in table `access_control_outbox`; deliver with `deliverPending(store, handler)` (idempotent by `eventId`). |

Wiring: `createApp({ accessControl: runtime })` in `backend/src/app.ts`. Routes live under `/api` (the Vite dev proxy forwards `/api`). Non-admin routes added by other modules go after `registerAccessControl` and before `notFoundHandler`.

Service principals: insert a row in `service_principal(name, secret_ref, active)`; `secret_ref` is the name of an environment variable (secret store) that holds the secret. There is no Admin API for principals yet.

## IdP setup (Google OIDC)
1. In Google Cloud Console create an OAuth client (web). Authorized redirect URI = `OIDC_REDIRECT_URI` (e.g. `https://<host>/api/auth/callback`).
2. Set `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` (secret store/env only), `OIDC_REDIRECT_URI`, `COOKIE_SECRET` (32+ random chars), `APP_BASE_URL`, `DATABASE_URL`, `INITIAL_ADMIN_EMAIL`.
3. Run `npm run migrate -w backend`, start the API. The initial Admin is seeded as `invited`; they become active on first sign-in.

## Break-glass runbook (no Admin can sign in)
1. Confirm the cause in `auth_audit` (`login_denied` detail, `login_error`).
2. If the IdP is down: wait; existing sessions keep working.
3. If no active Admin exists: with DB access, run in one transaction
   `UPDATE "user" SET role='admin', status='active', version=version+1, updated_at=now() WHERE lower(email)='<email>';`
   then have that person sign in. (`auth_audit` is append-only; record the action there with an INSERT of type `role_changed` and a note in `detail`.)
4. Alternatively set `INITIAL_ADMIN_EMAIL` to a new address and restart (seeds a new invited Admin).
