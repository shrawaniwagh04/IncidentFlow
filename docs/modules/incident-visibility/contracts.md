# Incident Visibility: API and contracts (T-22, T-35)

## Endpoints this module serves (all `GET`, session required, every role)
| Path | Notes |
|---|---|
| `/api/dashboard` | `{active, resolvedRecent, counts, generatedAt}`; ETag excludes `generatedAt`; 304 on `If-None-Match` |
| `/api/incidents` | `status`, `severity`, `service` (comma list, repeated key or `name[]`), `ic` (user id or `me`), `from`, `to` (date or ISO; date-only `to` is end of day UTC), `q` (≤ 100), `sort` (`declared_at`, `severity`, `status`; `-` = descending; default `-declared_at`), `page` (≤ 10000), `pageSize` (≤ 100, default 25), `includeArchived` (Admin only: others get 403). 400 returns `fields` per bad parameter. An id-like `q` (`INC-5`, `5`) puts that incident first and also matches text. |
| `/api/incidents/:publicId/version` | `{version, updatedAt, archived}`; 404 if unknown |

Run `npm run migrate -w backend` for the indexes. Wiring: `createApp({ ..., incidentVisibility: { store: new KnexVisibilityStore(db), log } })`.

## Contracts used from other modules (read only)
| Section | Call | Status |
|---|---|---|
| Header, summary | `GET /api/incidents/:id` (lifecycle), gated by `/version` | built |
| People | `GET /api/incidents/:id/people` (roles) | built |
| Timeline (Admin/Responder) | `GET /api/incidents/:id/timeline?since=&cursor=` (timeline) | built |
| Status updates | `GET /api/incidents/:id/updates` (timeline) | built |
| Action items | `GET /api/incidents/:id/action-items` (action-item design). **Assumed** list shape `{items:[{publicId,title,status,dueDate?,owner?:{displayName}}]}`; the design says only "list". A 404 shows "not available yet". | module not built |
Each owner's list endpoints answer 304 through Express's default ETag, so section polls are conditional without any change in those modules.
