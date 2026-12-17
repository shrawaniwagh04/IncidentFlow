---
module: incident-visibility
doc: spec
status: draft
updated: 2026-12-17
---

# Incident Visibility — Spec

## Purpose
Gives every user a fast, accurate view of incidents: a dashboard of what is active now, a filterable incident list, and one incident detail page that brings together summary, people, timeline, status updates and action items, kept current without reloading.

## Problem / goal
During an outage people ask "what is on fire, who has it, what is the latest?" Goal: answer that in one glance (dashboard), find any past incident quickly (list/search), and watch one incident evolve live (detail) within 15 s of any change, within the 2 s p95 page-load target.

## Users / personas
- **Stakeholder** – mostly consumes: dashboard and detail, mainly the latest status.
- **Responder / IC** – scans active incidents, opens detail while working, may be on a phone.
- **Admin** – same, plus can include archived incidents.

## Scope
**In scope:** dashboard (active + recent resolved), incident list with filter/search/sort/pagination, incident detail page layout and composition, live refresh (polling in v1), loading/empty/error/stale states, responsive and accessible UI for these views.

**Out of scope (owned elsewhere):** creating/changing incidents (`incident-lifecycle`), IC and responder management (`incident-roles`), timeline entries and status-update posting (`incident-timeline`), action item CRUD and the cross-incident "my action items" view (`action-item`), Markdown export (`incident-timeline`, FR-27), notifications, saved views, analytics/reports.

## Requirements
| ID | Requirement | Priority | Source |
|---|---|---|---|
| REQ-1 | Dashboard lists all non-archived incidents whose status ≠ Resolved, sorted by severity (SEV1 first) then age (oldest declared first). Each row shows ID, title, severity, status, services, IC, age (time since last update, decided 2026-12-17). | Must | FR-17 |
| REQ-2 | Dashboard also lists recently resolved incidents (resolved in the last 7 days, newest first, max 20) with a link to the full list. | Must | FR-17 |
| REQ-3 | Incident list filters by status, severity, service, IC and declared-date range (any combination, multi-select for status/severity/service). | Must | FR-18 |
| REQ-4 | List supports free-text search over incident ID (exact, e.g. `INC-123` or `123`) and title/description (partial, case-insensitive), combinable with filters. | Must | FR-18 |
| REQ-5 | List is paginated (default 25), sortable by declared date, severity or status; filter/search/sort/page state is in the URL so views are shareable and survive reload. | Should | FR-18 |
| REQ-6 | Archived incidents are hidden from dashboard and list by default; Admin can include them with a toggle. | Should | NFR-12 |
| REQ-7 | Incident detail shows in one view: ID, title, description, status, severity (with description), affected services, resolution summary (if any), IC and responders with role labels, timeline, status updates (separate from timeline), and action items. | Must | FR-19, FR-16 |
| REQ-8 | Each detail section loads independently; if one section's source fails or is slow, that section shows an error with retry while the rest of the page stays usable. | Must | FR-19, NFR-1 |
| REQ-9 | Detail page, dashboard and list reflect changes made by others without manual reload within ≤ 15 s (v1: polling; polls pause while the tab is hidden and refresh immediately when it becomes visible). | Must | FR-20 |
| REQ-10 | Live refresh never discards in-progress user input, never moves the focus or scroll position unexpectedly, announces meaningful changes to assistive tech, and shows a visible "connection lost / last updated" indicator when refresh fails. | Should | FR-20, NFR-8 |
| REQ-11 | All read endpoints require authentication and are authorised server-side; every authenticated role can read dashboard, list and detail (Stakeholders see status updates only, not internal timeline entries; decided 2026-12-17, Q-1). | Must | NFR-5, FR-26 |
| REQ-12 | Dashboard, list and detail load in ≤ 2 s p95 with 200 users and 50 concurrent active incidents; refresh polls are cheap (conditional requests). | Must | NFR-2, NFR-3 |
| REQ-13 | Views are responsive (desktop and mobile) and meet WCAG 2.1 AA, including keyboard operation and non-colour severity/status cues. | Must | NFR-8 |
| REQ-14 | Times are shown in the user's local timezone with the UTC value available on hover/focus; ages are relative ("2h 15m") and update while the page is open. | Should | NFR-10 |
| REQ-15 | Every view has defined loading, empty (no incidents / no results), error and stale states with plain-language messages. | Should | NFR-8 (design-derived) |
| REQ-16 | Dashboard and list offer a one-click "Commanded by me" quick filter (IC = current user). | Could | FR-18 (convenience) |

## Scenarios and acceptance criteria
**S1 Dashboard order (REQ-1, 2)** Given SEV2 (older), SEV1 (newer), SEV2 (newer) active incidents, when I open the dashboard, then order is SEV1, SEV2 older, SEV2 newer; resolved appear below in their own section.

**S2 Filter and search (REQ-3, 4, 5)** Given 200 incidents, when I filter status = Resolved, service = Payments, date = last 30 days and search "timeout", then only matching incidents appear, the URL contains the state, and reloading restores it.

**S3 Detail in one view (REQ-7)** Given an incident with 3 responders, 10 timeline entries, 2 updates and 4 action items, when I open `INC-7`, then all appear on the page without further navigation.

**S4 Partial failure (REQ-8)** Given the timeline source is down, when I open the detail, then summary, people, updates and actions render and the timeline section shows "Couldn't load timeline" with Retry.

**S5 Live update (REQ-9, 10)** Given I am viewing INC-7 and the IC changes status to Mitigating, then within 15 s my page shows Mitigating, a polite announcement is made, and my half-typed text elsewhere on the page is preserved.

**S6 Offline (REQ-10)** Given my network drops, then an indicator shows "Offline — last updated 12:04" and normal updating resumes on reconnect without a reload.

**S7 Authorization (REQ-11)** Given no session, any read endpoint returns 401.

## Non-functional requirements
- **Performance:** REQ-12. Poll interval 10 s ± jitter; conditional requests return 304 when nothing changed.
- **Security:** server-side authz; search/filter inputs validated and parameterised; output escaped (user text in titles/notes).
- **Accessibility:** REQ-13; live region politeness; focus management; reduced-motion respected.
- **Reliability:** read views must work even when Slack/Jira are down (no dependency on integrations).
- **Observability:** structured logs for list/dashboard/detail latency; metric for poll 304 ratio and section failure rate.

## UI / UX requirements
- **Dashboard:** summary counts by severity at top; active list as cards on mobile, table on desktop; severity shown as text + icon + colour; row is a single link/target to the detail page.
- **List:** filter bar collapses into a "Filters (n)" panel on mobile; active filters shown as removable chips; "Clear all"; result count announced after filtering; sticky header on desktop.
- **Detail:** header (ID, title, severity, status, IC) stays visible; layout: summary and people on top, then timeline and updates side by side on desktop (tabs on mobile: Timeline | Updates | Actions); latest status update highlighted for Stakeholders.
- **Live behaviour:** new timeline entries appear at the position by time; if user has scrolled away, show a "N new entries" button instead of jumping.
- **States:** skeleton loaders, empty states with next action ("Declare incident" for Responder/Admin only), error with Retry, stale indicator.
- **Responsive:** supports 375 px width, touch targets ≥ 44 px.

## Dependencies
- `incident-lifecycle` – incident, severity, service data; status/severity/IC fields; archive flag; `GET /incidents/{publicId}`, `GET /severities`, `GET /services`.
- `incident-roles` (planned) – people list: IC and responders with role labels. Until built, IC comes from `incident.commander_id` and responders list is empty.
- `incident-timeline` (planned) – timeline entries and stakeholder status updates read APIs.
- `action-item` (planned) – action items for an incident read API.
- `access-control` – session and global role.

## Assumptions / Open questions
- A-1: Active = status ≠ Resolved and not archived.
- A-2: "Recent resolved" = last 7 days, max 20 (configurable constant).
- A-3: Polling (10 s) satisfies FR-20 for v1; server-sent events deferred.
- A-4: List searches ID, title and description only (not timeline notes).
- A-5: Default list sort is declared date descending; dashboard sort fixed per FR-17.
- A-6: Detail aggregates from each module's own read API (no shared database access across modules).
- Q-1: Do Stakeholders see the internal timeline, or only status updates? (FR-19 vs FR-26 ambiguity; same as lifecycle Q-4.) **Resolved 2026-12-17: status updates only; Stakeholders do not see the internal timeline or change history.**
- Q-2: Is full-text search over timeline notes wanted later?
- Q-3: Does "age" mean time since declared or time since last update? **Resolved 2026-12-17: time since last update.** Dashboard sort stays severity then oldest declared first (confirmed 2026-12-17).
- Q-4: Is a hosted pagination size above 100 ever needed? (Assumed max 100.)
