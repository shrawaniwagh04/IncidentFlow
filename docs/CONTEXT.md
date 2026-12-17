# Incident Flow: Global Context (single source of truth)

Read this first in every session. It records **decisions and current state**. It links to the detailed docs and does not copy them. If this file and another doc disagree, fix the disagreement and update this file.

**Rule for edits:** only the user's decisions go in "Decided". Anything proposed by Claude and not yet confirmed goes in "Recommended defaults". Anything unresolved goes in "Open questions". Never move an item to "Decided" without the user's say-so. Add a date to every change in the Changelog.

## 1. Where the truth lives

| Topic | Source |
|---|---|
| Scope, FR-1…FR-40, NFR-1…NFR-12 | [discovery/requirements.md](discovery/requirements.md) |
| Module index and build order | [modules/README.md](modules/README.md) |
| Per-module spec / design / plan / tasks / test / review | `docs/modules/<module>/` |
| Module build progress | `docs/modules/<module>/build-status.md` (none exist yet) |
| Working rules for Claude | [../CLAUDE.md](../CLAUDE.md) |
| Decisions, stack, open questions | **this file** |

## 2. Decided (by the user)

| Date | Decision |
|---|---|
| 2026-12-17 | Frontend is **React**. Backend is **Node.js**. |
| 2026-12-17 | For all other stack choices, use Claude's recommendations (see section 3). These are delegated, but they are not confirmed individually. |
| 2026-12-17 | Backend framework is **Express** (with Zod, per section 3). Backend is **Node.js + TypeScript + PostgreSQL**. Frontend is **React + TypeScript (Vite)**. |
| 2026-12-17 | SSO is **Google via OIDC** (discovery Q1 / access-control Q-1). |
| 2026-12-17 | Hosting is **AWS**, with no data-residency constraints (discovery Q2). |
| 2026-12-17 | Severity definitions and SLAs are **out of scope for v1** (discovery Q3); severities are simple keys and descriptions. |
| 2026-12-17 | access-control Q-2: the app **sends invite emails**. This differs from spec A-4 (pending record only). The email provider is not chosen yet; the spec still needs updating. |
| 2026-12-17 | incident-lifecycle Q-1 / A-2: the declarer **must pick an IC other than themselves**, and **at least one affected service is required**. Q-1 differs from the spec's assumption; the spec still needs updating. |
| 2026-12-17 | incident-lifecycle Q-3 confirmed (severity description changes apply retroactively; descriptions are live lookups) and Q-7 confirmed (no request-change path for non-IC responders). |
| 2026-12-17 | access-control Q-3 and Q-6: accepted spec assumptions (8 h idle / 24 h absolute sessions; emails visible in user pickers). |
| 2026-12-17 | Stakeholders see **status updates only**, not the internal timeline or change history (lifecycle Q-4 stands). incident-visibility Q-1 is overridden; its spec still needs updating. |
| 2026-12-17 | incident-roles Q-1 to Q-4: accepted spec assumptions (no self-leave; manual reassign of an inactive IC with a banner; immediate handoff; no Stakeholder observers). |
| 2026-12-17 | incident-timeline Q-1 to Q-3: accepted spec assumptions (plain text notes; status updates not editable; no Stakeholder Markdown export). |
| 2026-12-17 | action-item Q-1 to Q-4: accepted spec assumptions (archived-incident items stay in my-items/overdue; deactivated-owner items flagged; due date required; Stakeholders read-only). |
| 2026-12-17 | incident-visibility: timeline-note search not in v1 but planned for later (Q-2); **"age" means time since last update** (Q-3, spec updated); the dashboard sort stays as is (severity, then oldest declared first); max page size 100 (Q-4). |
| 2026-12-17 | integration-resilience Q-1/2/4: accepted spec assumptions. Q-3: **email admins via AWS SES** when backlog alerts fire (an alert channel independent of Slack). |
| 2026-12-17 | access-control R-C2: **one generic denial message** for uninvited and deactivated users; reason only in the audit log. Invite email: build the adapter with console/test senders now, provider still open. User chose to skip installing PostgreSQL locally. |
| 2026-12-17 | slack-integration Q-1 to Q-6: accepted all spec assumptions. |
| 2026-12-17 | jira-integration Q-1 to Q-7: accepted all spec assumptions (service-account API token, 60 s polling, one-way status sync, keep polling Done items 7 days, fixed-value mandatory custom fields, Won't Do by resolution name). |

Standing rules, from CLAUDE.md:
- Ask a human when in doubt.
- Do not hallucinate.
- No subagents or Workflow.
- After each module is built, commit and push to `main` (remote `origin`, `github.com/shrawaniwagh04/IncidentFlow`).

## 3. Recommended defaults (delegated; change any of them freely)

The docs only assume "REST/JSON API over a relational database with an async job/outbox worker" and "DB-backed queue, no external broker in v1" (integration-resilience A-1). These picks fit those constraints.

| Area | Recommendation | Why it fits the docs |
|---|---|---|
| Language | TypeScript on both FE and BE | Shared types for the event schema `{eventId, type, incidentId, actorId?, at, payload}` and the API |
| Backend | Node.js LTS + Express, with Zod for request validation | Plain REST/JSON; a middleware chain suits the `requireRole` guard |
| Database | PostgreSQL | Transactions for the outbox pattern; grants for append-only tables (INSERT/SELECT only); `SELECT … FOR UPDATE SKIP LOCKED` for a DB-backed queue; UTC `timestamptz` |
| Migrations / queries | Knex, with module-prefixed migration files | CLAUDE.md requires module-prefixed migration names; this avoids one shared schema file |
| Worker | Separate Node process that polls the outbox and job tables | Outbox delivery and integration retries with backoff, with no broker |
| Frontend | Vite + React + React Router; TanStack Query | 10 s polling for live updates (incident-visibility A-3) |
| Auth | OIDC through an adapter interface (e.g. `openid-client`) | Design is protocol-neutral; the IdP is still open (Q-1 below) |
| Tests | Vitest and Supertest (BE), Vitest and Testing Library (FE), Playwright later for E2E | Tests are written alongside the code (`test.md` TC-n) |
| Layout | `src/modules/<module-name>/` (per CLAUDE.md); frontend and backend as separate packages, exact tree to be fixed in the access-control Phase 0 | Matches CLAUDE.md |

Created 2026-12-17: package manifests, build/test commands and the folder layout (`backend/`, `frontend/`; see CLAUDE.md). Express is confirmed. Knex and the rest of this table are still recommended defaults. No lint tooling yet.

## 4. Current state

- Repo has the docs and a project skeleton (backend `/health` endpoint, frontend placeholder; typecheck, build and tests pass). No module code and no commits yet.
- All 9 modules are `draft`, and none is claimed or built.
- access-control is **in progress** (most tasks done; DB-dependent tasks T-2/T-3/T-9/T-26 and manual T-27 outstanding; see its build-status.md). Original next step: build **access-control** (first in the build order) with `build-module`. Its T-1/T-2 (config loader, migration tooling, test DB fixture) are still to do and are not ticked.

Build order: 1. access-control → 2. incident-lifecycle → 3. incident-roles, incident-timeline, action-item → 4. incident-visibility → 5. integration-resilience → 6. slack-integration, jira-integration.

- incident-lifecycle: built **at the user's request while access-control was still in-progress** (2026-12-17), using access-control's `x-dev-user` stub. Backend, migration and UI done; T-1, T-2, T-25, T-27, T-28 open; DB tests ran on PGlite only. See its build-status.md. Marked `done` at the user's request (2026-12-17) with those items accepted as follow-ups.

- incident-timeline: built **at the user's request while incident-lifecycle and access-control were not `done`** (2026-12-17). Backend, migration, UI done; T-23 (real load test), T-24 (manual a11y), T-25 (metrics backend/alerts) open; DB tests ran on PGlite only. `state` left `in-progress` until the user accepts those follow-ups. See its build-status.md.

- incident-roles: built **at the user's request while incident-lifecycle and access-control were not `done`** (2026-12-17), on the dev identity stub. Backend, migration and UI done; T-20 (real-concurrency run), T-22 (load), T-23 (manual a11y), T-24 (inactive-IC gauge) open; DB tests ran on PGlite only. `state` left `in-progress`. See its build-status.md. Deviation: role-change history is Admin/Responder only (Stakeholder decision).

- incident-visibility: built **at the user's request while access-control, incident-roles and incident-timeline were not `done` and action-item was not built** (2026-12-17). Dashboard, list/search, detail page, live refresh done; T-31..T-35 open; action-items section is a contract stub (404 shows "not available yet"). DB tests ran on PGlite only. `state` left `in-progress`. See its build-status.md and contracts.md.

## 5. Invariants (from requirements; never break)

- Timeline and audit logs are append-only. Corrections are new entries. Incidents are never hard-deleted (archive only).
- Role checks are enforced server-side on every call. All writes are attributed to the acting user.
- Timestamps are stored in UTC.
- Secrets come from env or a secret store, and never appear in code, logs, or the UI.
- Edits and state changes use optimistic locking (`version`), returning 409 on a stale version.
- Incident write, audit row, and outbox row commit in one transaction. Consumers are idempotent by `eventId`.
- Slack/Jira failure never blocks a core incident action (FR-40, NFR-9).
- Modules talk only through the interfaces in their `design.md`. Once `incident-roles` exists, it is the only writer of `commander_id`.

## 6. Open questions (do not resolve silently; ask the user)

Discovery (`requirements.md` §8): Q1, Q2 and Q3 are answered (see section 2).

Open follow-ups from those answers:
- Which email provider sends invites (for example AWS SES)?

Module-level questions: all answered (see section 2). The access-control, incident-lifecycle and incident-visibility specs were updated on 2026-12-17; requirements.md (FR-3, FR-13, FR-19, Q1-Q3) and the affected design/test/tasks/plan docs were updated too. slack-integration docs were updated so the Slack declare modal asks for an IC (IC ≠ declarer).

Nothing module-level is unconfirmed.

Resolved cross-module (recorded in the specs): lifecycle Q-4 (Stakeholders see status updates only; change history is Admin/Responder only), Q-5 (inactive IC is flagged and an Admin reassigns), Q-6 (archiving never blocks on open items).

## 7. Changelog

- 2026-12-17: incident-visibility built with stubs for action-item (user's choice). Reviews run; open items in its build-status.md.
- 2026-12-17: incident-lifecycle built against the dev identity stub (user's choice). Reviews run; open items in its build-status.md.
- 2026-12-17: access-control built except DB-dependent and manual tasks (user chose not to install PostgreSQL). User decided: one generic denial message for all denied sign-ins (review R-C2); invite emails use an adapter with console/test senders for now.
- 2026-12-17: File created. Recorded React + Node as decided, with other stack choices delegated to Claude's recommendations.
- 2026-12-17: Recorded stack, Google OIDC, AWS, no SLAs, invite emails, declare rules and session/email assumptions as decided.
- 2026-12-17: Recorded answers for all remaining module-level questions, plus the Stakeholder visibility conflict.
- 2026-12-17: Updated access-control, incident-lifecycle and incident-visibility specs to the decisions. Confirmed Express.
- 2026-12-17: Updated requirements.md and the lifecycle, access-control, roles and visibility design/test/tasks/plan docs to match.
- 2026-12-17: Updated slack-integration for the IC pick; confirmed dashboard sort stays severity then oldest declared first.
- 2026-12-17: Confirmed lifecycle Q-3 and Q-7. Scaffolded the project (npm workspaces: backend, frontend).
