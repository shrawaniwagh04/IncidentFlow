---
module: incident-visibility
doc: tasks
status: draft
updated: 2026-12-17
---

# Incident Visibility — Tasks

Format: `T-n title (REQs) [size] [depends]`. Paths indicative until stack is chosen.

## P0 Foundations
- [x] T-1 Build `SeverityBadge` and `StatusBadge` (text + icon + colour, AA contrast) (REQ-13) [S]
- [x] T-2 Build `RelativeTime`/`<time>` with local display and UTC tooltip (REQ-14) [S]
- [x] T-3 Build `LiveRegion` (polite, batched announcements) (REQ-10, REQ-13) [S]
- [x] T-4 Build skeleton, empty, error-with-retry and stale-indicator components (REQ-15) [M]
- [x] T-5 API client with ETag/If-None-Match and error mapping (REQ-9, REQ-12) [M]
- [x] T-6 Seed script: 200 incidents, 5 services, 4 severities, mixed statuses/dates, one archived (REQ-12) [S] — done when seed runs in CI

## P1 Dashboard
- [x] T-7 Migration: indexes on incident (status,severity,declared_at), (commander_id,status), partial archived, `incident_service` (REQ-1, REQ-12) [S]
- [x] T-8 API `GET /dashboard` with active sort, recent resolved (7 days, max 20), counts, ETag (REQ-1, REQ-2, REQ-11) [M] [depends: T-7]
- [x] T-9 Dashboard UI: counts bar, active table/cards, recent resolved, row links (REQ-1, REQ-2, REQ-13) [M] [depends: T-1, T-2, T-8]
- [x] T-10 Dashboard states: loading, empty, error (REQ-15) [S] [depends: T-4, T-9]

## P2 List and search
- [x] T-11 API `GET /incidents` filters + validation + pagination + sort (REQ-3, REQ-5, REQ-11) [M] [depends: T-7]
- [x] T-12 Search: trigram/FTS index migration, ID exact match, input limits (REQ-4) [M] [depends: T-11]
- [x] T-13 `includeArchived` Admin-only handling (REQ-6, REQ-11) [S] [depends: T-11]
- [x] T-14 List UI: results table/cards, sortable headers with `aria-sort`, pagination (REQ-5, REQ-13) [M] [depends: T-11]
- [x] T-15 Filter bar, chips, clear-all, mobile filter panel, result-count announcement (REQ-3, REQ-13) [M] [depends: T-14]
- [x] T-16 URL state sync for filters/search/sort/page (REQ-5) [S] [depends: T-15]
- [x] T-17 "Commanded by me" quick filter (REQ-16) [S] [depends: T-15]
- [x] T-18 List states: loading, empty (no incidents / no results with Clear filters), error (REQ-15) [S] [depends: T-14]

## P3 Detail page
- [x] T-19 Detail layout: sticky header, summary card, desktop two-column, mobile tabs (REQ-7, REQ-13) [M] [depends: T-1]
- [x] T-20 Summary and people sections from lifecycle (IC from `commander_id`) with contract stub for roles (REQ-7) [M] [depends: T-19]
- [x] T-21 Timeline, updates, actions section components against contract stubs, each with own loading/error/retry (REQ-7, REQ-8, REQ-15) [L] [depends: T-19, T-4]
- [x] T-22 Record read-API contracts needed from roles/timeline/action-item and agree ETag/cursor support (REQ-8, REQ-9) [S]
- [x] T-23 Apply decided Q-1 (Stakeholders see status updates only) to the timeline section (REQ-11) [S] [depends: T-21]

## P4 Live refresh
- [x] T-24 API `GET /incidents/{id}/version` with ETag (REQ-9, REQ-12) [S] [depends: T-8]
- [x] T-25 Refresh controller: 10 s ± jitter polling, pause when hidden, refresh on focus, backoff, refresh after local mutation (REQ-9) [M] [depends: T-5]
- [x] T-26 Integrate controller in dashboard, list and detail; incremental timeline by cursor (REQ-9) [M] [depends: T-25, T-21, T-9, T-14]
- [x] T-27 No-disruption rules: preserve drafts, keep focus/scroll, "N new entries" button, "Apply new order" on dashboard (REQ-10) [M] [depends: T-26]
- [x] T-28 RefreshIndicator ("Last updated" / offline) and live announcements (REQ-10, REQ-14) [S] [depends: T-26, T-3]
- [x] T-29 Relative age ticking every 30 s (REQ-14) [S] [depends: T-2]

## P5 Hardening
- [x] T-30 Authz tests on all read endpoints and Admin-only options (REQ-11) [S] [depends: T-13, T-24]
- [ ] T-31 Load test dashboard/list/detail at 200 users, 50 active; verify poll 304 ratio (REQ-12) [M] [depends: T-26]
- [ ] T-32 Accessibility audit: axe in CI, keyboard-only, screen reader (NVDA/VoiceOver), zoom 200%, reduced motion (REQ-13) [M] [depends: T-27]
- [ ] T-33 Responsive pass at 375/768/1280 px, touch targets ≥ 44 px (REQ-13) [S] [depends: T-27]
- [ ] T-34 Metrics, structured logs, alerts for latency and section failures (REQ-12, REQ-8) [S] [depends: T-26]
- [ ] T-35 Docs: API reference and UI behaviour notes; run `ui-review` and `ux-review` on built UI (all) [S] [depends: T-32]

## Build notes (2026-12-17)
- Ticked T-1..T-30 with passing tests: backend 28 memory-store tests + 7 PostgreSQL tests (PGlite, `TEST_DB_POOL_MAX=1`); frontend 46 tests (refresh controller, URL codec, dashboard, list, detail).
- T-1: badges are reused from incident-lifecycle (`Badges.tsx`), not copied. T-6: the seed runs inside the PostgreSQL test (PGlite); there is no CI yet. T-12: the migration creates trigram indexes when `pg_trgm` can be created and skips them with a notice otherwise.
- T-22: contracts recorded in `contracts.md`. T-26: the timeline reuses incident-timeline's `useTimeline` (incremental `since` polling).
- **Not done:** T-31 (load test), T-32 (axe not installed; keyboard/screen-reader/zoom passes are manual), T-33 (manual responsive pass; CSS exists, not checked in a browser), T-34 (in-process metrics and structured logs only; no backend or alerts), T-35 (API reference is `contracts.md`; `ui-review` / `ux-review` not run).
