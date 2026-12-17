# Incident Roles: API reference and interface for other modules (T-25)

Code: `backend/src/modules/incident-roles/` (import from `index.ts`), UI: `frontend/src/modules/incident-roles/` (`PeoplePanel`, mounted in the incident page).
Wiring: `createApp({ accessControl, incidentLifecycle, incidentRoles: { store, log } })`; routes under `/api`. Run `npm run migrate -w backend` first (after the lifecycle migration).

## REST API (session required; `x-dev-user: <email>` works when `DEV_IDENTITY_STUB=true`)
Errors: `{code, message, fields?}`. 400 validation, 401, 403, 404, 409, 422.

| Route | Roles | Body | Result |
|---|---|---|---|
| `GET /incidents/:publicId/people` | any | | `{archived, commander:{user:{id,displayName}, active}, responders:[{user, active, label, addedAt}]}`; IC first, never duplicated in `responders` |
| `GET /incidents/:publicId/people/changes` | Admin, Responder | | `{items:[{id,type,at,note,before,after,actor,subject}]}` oldest first |
| `PUT /incidents/:publicId/commander` | IC, Admin | `{toUserId, expectedCommanderId, note?}` | 200 people. 409 `commander_changed` with `current` people when the expected IC is stale. 422 `invalid_commander` (inactive, Stakeholder, unknown), `same_commander`, `incident_archived` |
| `POST .../responders` | IC, Admin | `{userId, label?}` | 201 people. 409 `already_responder`. 422 `ineligible_user`, `already_commander`, `incident_archived` |
| `PATCH .../responders/:userId` | IC, Admin | `{label}` (`null` or empty clears; max 40) | 200 people. 404 if not a responder |
| `DELETE .../responders/:userId` | IC, Admin | | 204. 422 `is_commander` ("hand off first"). 404 if not a responder |

There is no hard delete: removal sets `removed_at`/`removed_by`. Role writes are allowed on Resolved incidents and rejected on archived ones. A handoff does not change `incident.version`.

## For other modules
- `incident.commander_id` is written only by `changeCommander` (incident-roles) after the declare insert. `isCommander(incidentId, userId)` from lifecycle sees the new IC immediately.
- Events go to lifecycle's `incident_outbox` in the same transaction as the write, with the same envelope and delivery rules (at-least-once, **idempotent by `eventId`**, per-incident order). Types (strings; not in lifecycle's TypeScript union):
  - `incident.commander_changed` payload `{publicId, from, to, note}`
  - `incident.responder_added` `{publicId, userId, label}`
  - `incident.responder_removed` `{publicId, userId, label}`
  - `incident.responder_label_changed` `{publicId, userId, before, after}`
  - `actorId` is the user who made the change.
- Tables (read-only for others): `incident_responder` (soft remove; active rows have `removed_at IS NULL`), `role_change` (append-only trigger).
- Inactive IC is derived at read time (`active:false` from the user directory); there is no event for it.
