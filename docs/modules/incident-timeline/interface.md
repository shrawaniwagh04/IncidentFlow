# Incident Timeline: API reference and interface for other modules (T-27)

Code: `backend/src/modules/incident-timeline/` (import from `index.ts`), UI: `frontend/src/modules/incident-timeline/`.
Wiring: `createApp({ accessControl, incidentLifecycle, incidentTimeline: { store, incidents, log } })`, where `incidents` is incident-lifecycle's store (read-only use). Routes are under `/api`. Run `npm run migrate -w backend` first (`20261217120000_incident_timeline_create_tables`).

## REST API (session required; `x-dev-user: <email>` works when `DEV_IDENTITY_STUB=true`)
Errors: `{code, message, fields?}`. 400 validation, 401, 403, 404, 422 rule (`archived`, `occurred_in_future`, `occurred_before_declared`).

| Route | Roles | Body / query | Response |
|---|---|---|---|
| `GET /incidents/:publicId/timeline?since=<seq>&limit=<1..200>&cursor=` | Admin, Responder | | `{items, nextCursor, maxSeq}` ordered by `(occurredAt, seq)` |
| `POST /incidents/:publicId/timeline/notes` | Admin, Responder | `{body (1..4000), occurredAt?}` | 201 entry |
| `POST /incidents/:publicId/timeline/:entryId/corrections` | Admin, Responder | `{body, occurredAt?}` | 201 entry; 404 if the entry is missing or in another incident |
| `GET /incidents/:publicId/updates?since=<seq>` | any role | | `{items (newest first), maxSeq}`: id, seq, message, status, postedAt, author.displayName only |
| `POST /incidents/:publicId/updates` | Admin, Responder | `{message (1..2000)}` | 201 update; does not change the incident status |
| `GET /incidents/:publicId/export.md?include=timeline,updates` | Admin, Responder | | `text/markdown` attachment `INC-n-timeline.md` |

There is no PUT/PATCH/DELETE route, and the database rejects UPDATE/DELETE. Writes to an archived incident are 422; a Resolved incident accepts them. `occurredAt` must be in `[declaredAt, now + 60 s]`.
Polling: call with `since=0`, then with the `maxSeq` of the previous (first) page; a backdated entry has a new seq, so it is never missed.

## For other modules
- **Feed events to the timeline.** `registerIncidentTimeline(app, opts)` returns `{handleEvent}`; `createConsumer(deps)` builds the same function. Use it as the handler of the producer's outbox worker (`startOutboxWorker(lifecycleStore, handleEvent, log)` in `server.ts`).
  Event envelope: `{eventId, type, incidentId, actorId?, at, payload}` (`eventEnvelope` in `contract.ts`). Handling is idempotent by `eventId` (unique `source_event_id`). Bad envelopes and unknown incidents are parked in `timeline_dead_letter` and acked.
  Lifecycle event types have text templates (`templates.ts`). Any other type shows "Event <type>" until a template is added there (roles, action-item and integration modules: add a `case` to `renderEvent`).
- **Consume `incident.status_update_posted`** (slack-integration): rows in `timeline_outbox`. Use `deliverPending` / `drain` / `startOutboxWorker` from `index.ts` with your handler. At-least-once; idempotent by `eventId`; a failing handler only reschedules its own row (1 s, 2 s, 4 s … max 5 min).
  Schema (`statusUpdatePostedEvent`): `{eventId, type:"incident.status_update_posted", incidentId, actorId, at, payload:{publicId, updateId, status, message}}`.
- **UI:** `TimelinePage`, `TimelineList`, `NoteForm`, `UpdatesPanel` and the `useTimeline(publicId, enabled)` polling hook (10 s, `since=<maxSeq>`, pauses in a hidden tab).
