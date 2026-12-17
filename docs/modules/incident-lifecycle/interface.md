# Incident Lifecycle: API reference and interface for other modules (T-23, T-29)

Code: `backend/src/modules/incident-lifecycle/` (import from `index.ts`), UI: `frontend/src/modules/incident-lifecycle/`.
Wiring: `createApp({ accessControl, incidentLifecycle: { store, log } })`; routes live under `/api`. Run `npm run migrate -w backend` first.

## REST API (all need a session; `x-dev-user: <email>` works when `DEV_IDENTITY_STUB=true`)
Errors: `{code, message, fields?}`. 400 validation, 401, 403, 404, 409 stale version (`{code:"stale_version", message, current}`), 422 rule.

| Route | Roles | Body | Notes |
|---|---|---|---|
| `POST /incidents` | Admin, Responder | `{title, description?, severity, serviceIds[], commanderId}` | 201. IC must be another active Admin/Responder. |
| `GET /incidents/:publicId` | any | | incident + services + live severity description + commander + `lastChange` |
| `PATCH /incidents/:publicId` | IC, Admin | `{version, title?, description?, serviceIds?}` | 422 on removing the last service |
| `POST .../severity` | IC, Admin | `{version, severity, reason?}` | |
| `POST .../status` | IC, Admin | `{version, status, reason?, resolutionSummary?}` | summary required (and only allowed) for `resolved` |
| `POST .../archive`, `.../unarchive` | Admin | `{version}` | archive only when Resolved |
| `GET .../changes` | Admin, Responder | | append-only history, oldest first |
| `GET /severities`, `PUT /severities/:key` | any / Admin | `{description}` | key is not editable |
| `GET /services?active=true\|false`, `POST /services`, `PATCH /services/:id` | any / Admin | `{name}` / `{name?, active?}` | 409 `duplicate_name` |

There is no DELETE route. Statuses: investigating, identified, mitigating, monitoring, resolved.

## For other modules
- `registerIncidentLifecycle(app, opts)` returns `{...deps, isCommander(incidentId: number, userId: string)}`.
- Events (table `incident_outbox`), envelope `IncidentEvent = {eventId, type, incidentId, actorId, at, payload:{publicId, before, after, reason}}`.
  Types: `incident.declared`, `.severity_changed`, `.status_changed`, `.resolved`, `.reopened`, `.edited`, `.archived`, `.unarchived`.
- Delivery: `deliverPending(store, handler)` / `drain(...)` / `startOutboxWorker(store, handler, log)`. At-least-once; **consumers must be idempotent by `eventId`**. Failure reschedules only that row (1 s, 2 s, 4 s … max 5 min). Order per incident is preserved.
- Reads for `incident-visibility`: tables `incident`, `incident_service`, `service`, `severity`, `incident_change` (read-only).
- Once `incident-roles` exists it becomes the only writer of `commander_id`.
