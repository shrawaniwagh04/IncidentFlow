---
module: incident-visibility
doc: design
status: draft
updated: 2026-12-17
---

# Incident Visibility — Design

## Overview and boundary
**Owns:** the read model for dashboard and list (queries, filters, search, sorting, pagination), the detail-page composition (UI + optional aggregate endpoint), the polling/refresh mechanism, and all UI states for these views.
**Consumes (read-only):** `incident-lifecycle` (incident, severity, service), `incident-roles` (people), `incident-timeline` (timeline entries, status updates), `action-item` (actions), `access-control` (identity/role).
**Writes nothing.** Mutations (status change, notes, etc.) are done by controls owned by other modules and embedded in the detail page; after a mutation the page triggers an immediate refresh.
Stack undecided; design assumes REST/JSON, a relational DB, and a web SPA or server-rendered UI with client-side polling.

## Architecture
```mermaid
flowchart LR
  UI[Dashboard / List / Detail UI] -->|poll 10s + ETag| VAPI[Visibility API]
  VAPI --> RM[(Incident read queries)]
  UI -->|section calls| TL[timeline API]
  UI --> RO[roles API]
  UI --> AI[action-item API]
  UI --> LC[lifecycle API]
  RM --- LCDB[(lifecycle tables)]
```
- **Visibility API:** `GET /incidents` (list/dashboard queries) and `GET /incidents/{id}/summary-version` (cheap change token).
- **Detail composition (client):** each section (summary, people, timeline, updates, actions) is a separate component with its own fetch, loading and error state (REQ-8). Alternative of a server-side aggregate rejected (see ADR-2).
- **Refresh controller (client):** one shared poller per page; interval 10 s ± 2 s jitter; pauses on `visibilitychange: hidden`; backoff on failure; triggers immediate refresh on tab focus and after local mutations.

## Data model
No new write tables. Read queries over lifecycle tables.
Suggested indexes (added by this module's migration on lifecycle tables):
- `incident(status, severity, declared_at)` for dashboard and list sort.
- `incident(commander_id, status)` for IC filter and "Commanded by me".
- `incident(archived_at)` partial index for archived = null.
- `incident_service(service_id, incident_id)` for service filter.
- Search: trigram/FTS index on `incident(title, description)`; exact lookup via `public_id` unique index.
- `incident.updated_at` index for change-token queries.

Dashboard sort: `ORDER BY severity_rank ASC, declared_at ASC` where `severity_rank` is SEV1=1 … SEV4=4 (derived from the severity key).

## API / interfaces
All require authentication; all roles may read. Errors: 400 invalid filter value, 401, 403, 404, 500. Times are ISO-8601 UTC.

| Method & path | Request | Response |
|---|---|---|
| `GET /dashboard` | – | `{active: [IncidentRow], resolvedRecent: [IncidentRow], counts: {SEV1..SEV4}, generatedAt}`; supports `If-None-Match` → 304 |
| `GET /incidents` | `status[]`, `severity[]`, `service[]`, `ic`, `from`, `to`, `q`, `sort` (`declared_at`/`severity`/`status`, `-` prefix desc), `page`, `pageSize` (≤ 100, default 25), `includeArchived` (Admin only) | `{items: [IncidentRow], page, pageSize, total}`; ETag |
| `GET /incidents/{publicId}/version` | – | `{version, updatedAt}` tiny change token (covers lifecycle fields); 304 supported |

Displayed "age" = time since `updatedAt` (decided 2026-12-17; the dashboard sort below is unchanged, confirmed 2026-12-17).

`IncidentRow` = `{publicId, title, severity, severityLabel, status, services[{id,name}], commander{id,name}, declaredAt, updatedAt, resolvedAt?, archived}`.

Detail sections call the owner modules (contracts this module requires; names assumed until those modules are designed):
- lifecycle: `GET /incidents/{publicId}`
- roles: `GET /incidents/{publicId}/people` → IC + responders with role labels
- timeline: `GET /incidents/{publicId}/timeline?after=<cursor>` and `GET /incidents/{publicId}/updates`
- action-item: `GET /incidents/{publicId}/actions`
Each owner returns its own `ETag`/cursor so polling is incremental. Required of owners: list endpoints must be cursor- or ETag-capable and ≤ 500 ms p95.

## Key flows
**Dashboard load:** UI calls `GET /dashboard` → renders skeleton then data → starts poller. Poll sends `If-None-Match`; 304 → no re-render; 200 → diff and patch rows, announce "N incidents changed" politely, never reorder under the user's pointer/focus without a visible "Updated" cue (rows re-sort only if focus is not inside the list, otherwise offer "Apply new order").
**List query:** filter change → debounce 300 ms for text, immediate for selects → URL updated → `GET /incidents` → results + count announced → poll re-uses same query.
**Detail load:** fetch five sections in parallel; header renders from lifecycle; others independent. Failure of a section → inline error + Retry; others unaffected (REQ-8).
**Detail refresh:** poll `/version` and each section's conditional endpoint; changed sections refetch incrementally (timeline by cursor). New timeline entries append; if the user is scrolled away from the live edge, show "N new entries" button. Form drafts live in component state outside the refreshed regions or are preserved by key (REQ-10).
**Failure path:** poll error → exponential backoff (10 → 20 → 40 s, cap 60 s) with "Offline / last updated hh:mm" indicator; success → clears indicator and refreshes at once.
**Mutation by self:** after a successful action the page refreshes the affected section immediately instead of waiting for the poll.

## Events
Produced: none. Consumed: none in v1 (polling). Future: subscribe to lifecycle/timeline outbox events to push via SSE (ADR-1).

## Security and permissions
| Capability | Admin | Responder | Stakeholder |
|---|---|---|---|
| Dashboard, list, detail | ✔ | ✔ | ✔ |
| `includeArchived` | ✔ | ✘ (ignored/403) | ✘ |
| Timeline internal entries | ✔ | ✔ | ✘ (status updates only, decided 2026-12-17) |
Authz checked server-side on each endpoint (NFR-5). Filter params validated against enums/ids; query parameterised; search input length ≤ 100; rendering escapes all user text; no secrets in responses. IC filter accepts user id only (no free text).

## Error handling and observability
Error shape `{code, message, fields?}` as in lifecycle. Client maps to plain-language messages (see UI states). Logs: endpoint, filter hash, latency, result count. Metrics: p95 latency per endpoint, 304 ratio, section failure rate, poll backoff count.

## UI design
- **Components:** `DashboardPage` (SeverityCounts, ActiveList, RecentResolved), `IncidentListPage` (FilterBar, FilterChips, ResultsTable/Cards, Pagination, SearchBox), `IncidentDetailPage` (Header, SummaryCard, PeoplePanel, TimelinePanel, UpdatesPanel, ActionsPanel, RefreshIndicator), shared `SeverityBadge`, `StatusBadge`, `RelativeTime`, `LiveRegion`.
- **Badges:** text + icon + colour; contrast ≥ 4.5:1; never colour-only.
- **Tables:** semantic `<table>` with sortable header buttons (`aria-sort`); mobile collapses to cards.
- **Live region:** single polite `aria-live` region for batched announcements ("INC-7 status is now Mitigating"); assertive never used.
- **Focus:** refresh never moves focus; dialogs trap focus; skip link to main content.
- **Reduced motion:** highlight of changed rows uses non-animated outline when `prefers-reduced-motion`.
- **Time:** `<time datetime=UTC>` with local text and title/tooltip UTC; relative ages re-render every 30 s.

## Alternatives and decisions
- **ADR-1 Polling vs SSE/WebSocket:** FR-20 allows polling ≤ 15 s; polling is stateless, simple to operate and works behind most proxies. SSE can be added later using lifecycle/timeline events. Chose polling 10 s with ETags.
- **ADR-2 Client-side composition vs server aggregate for detail:** an aggregate endpoint would couple modules and make one failing source fail the whole page (violates REQ-8). Chose per-section calls.
- **ADR-3 Read directly from lifecycle tables vs separate projection:** at 200 users/50 active incidents, indexed queries suffice; projection adds sync complexity. Revisit if p95 targets are missed.
- **ADR-4 Offset pagination vs keyset:** result sets are small (hundreds to low thousands); offset keeps page numbers and URL sharing simple.
- **ADR-5 DB trigram/FTS vs external search engine:** external engine is overkill for v1.

## Requirement mapping
| REQ | Design element |
|---|---|
| REQ-1 | `GET /dashboard` active sort, index `(status,severity,declared_at)`, ActiveList |
| REQ-2 | `GET /dashboard` `resolvedRecent`, RecentResolved |
| REQ-3 | `GET /incidents` filters, FilterBar/Chips, indexes |
| REQ-4 | `q` param, trigram/FTS + `public_id` lookup, SearchBox |
| REQ-5 | `sort`/`page`/`pageSize`, URL state, Pagination |
| REQ-6 | `includeArchived` param (Admin), partial index |
| REQ-7 | IncidentDetailPage + section APIs |
| REQ-8 | independent section components, per-section error/retry, ADR-2 |
| REQ-9 | Refresh controller, ETag/304, `/version` token |
| REQ-10 | Refresh controller rules, LiveRegion, RefreshIndicator, "N new" button |
| REQ-11 | Authz on all endpoints, permission table |
| REQ-12 | indexes, ETag/304, section parallel fetch, ADR-3 |
| REQ-13 | UI design (semantic markup, badges, focus, mobile cards) |
| REQ-14 | `<time>` + RelativeTime |
| REQ-15 | Skeleton/empty/error/stale components, error mapping |
| REQ-16 | `ic=me` quick filter chip |

## Deviations (build, 2026-12-17)
- Action-item path is `/incidents/{id}/action-items` (from its design), not `/actions` as written above.
- `includeArchived` by a non-Admin returns 403 (design allowed "ignored/403"). The dashboard never includes archived incidents; only the list has the toggle.
- The detail page is a read view. Mutating controls stay in their owner modules: the lifecycle page moved to `/incidents/:publicId/manage` (link "Manage incident"); status updates are posted on the timeline page. Only the note form (`NoteForm`) is embedded in the timeline section.
- Each section runs its own poller (plus the `/version` gate for the header) instead of one shared poller. The timeline reuses incident-timeline's `useTimeline` (10 s, no jitter; it does not poll at once when the tab becomes visible).
- Trigram indexes are created only if `pg_trgm` can be created; otherwise search scans sequentially.
- Dashboard "Apply new order" lock also applies while the pointer hovers over the table, not only on keyboard focus.
