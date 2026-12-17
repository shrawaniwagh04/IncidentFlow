# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Source of truth

**Read `docs/CONTEXT.md` first in every session.** It holds the decisions made so far (e.g. stack), current state, and open questions. Update it whenever the user decides something. Do not record unconfirmed assumptions as decided.

## Working rules (set by the repo owner)

1. **Ask a human when in doubt.** If a requirement, design detail, or decision is unclear or open, stop and ask the user instead of guessing. The docs list open questions (e.g. `docs/discovery/requirements.md` §8, and `Q-n`/`A-n` items in each module's spec/plan); do not resolve them silently.
2. **Do not hallucinate.** Only state or implement what is in the docs or the code. Never invent commands, endpoints, files, or stack choices. If something is not written down, say so.
3. **Do not use subagents** (the Agent tool or Workflow) from now on. Do all work in the main session.
4. **After each module is built, commit the changes and push to `main`.** This overrides the `build-module` skill's "commit only if the user asks" and its worktree/branch-per-module recommendation. Remote is `origin` (`github.com/shrawaniwagh04/IncidentFlow`). The repo currently has no commits.
5. **After each module is built, review before committing.** Run the `code-quality-review` skill and the `performance-review` skill on the module's code, then go through every TC-n in the module's `test.md` and confirm each one is covered and passing. Fix the issues found, then commit the changes (and push, per rule 4) once per module. Do not commit a module until these reviews and the test-case walkthrough are done.

## Current state

The repo has the docs plus a **project skeleton** (scaffolded 2026-12-17) and no module code yet. Layout: npm workspaces with `backend/` (Node.js, TypeScript, Express, Zod, Knex, PostgreSQL; module code goes in `backend/src/modules/<module-name>/`, migrations in `backend/migrations/` with module-prefixed names) and `frontend/` (Vite, React, TypeScript, React Router, TanStack Query). The skeleton only has a `/health` endpoint and a placeholder `App`; there is no config loader, migration, or auth yet (those are access-control tasks T-1 onward).

Commands (run from the repo root):
- `npm install`, `npm run typecheck`, `npm run build`, `npm test` (backend and frontend)
- `npm run dev:api` (API on `PORT`, default 3000), `npm run dev:web` (Vite, proxies `/api` to the API)
- One backend test file: `npm test -w backend -- test/health.test.ts`; one frontend test file: `npm test -w frontend -- src/App.test.tsx`
- `npm run migrate -w backend` needs `DATABASE_URL` (see `.env.example`); no migrations exist yet. Lint is not set up.

## What the product is

Incident Flow is a single-tenant internal web app and REST API for coordinating production incidents. It covers declaring and managing incidents, per-incident roles, an append-only timeline, stakeholder updates, and action items. It integrates with Slack and Jira Cloud. Auth is SSO only (OIDC/SAML). Source of truth for scope: `docs/discovery/requirements.md` (FR-1…FR-40, NFR-1…NFR-12). v1 explicitly excludes postmortem workflow, Teams, alert ingestion, a public status page, multi-tenancy, and on-call paging.

## Docs layout and how modules work

Work is organized as 9 self-contained modules under `docs/modules/<module>/`. Each has `spec.md`, `design.md`, `plan.md`, `tasks.md`, `test.md`, and `review.md`. `docs/modules/README.md` is the index and the suggested build order:

1. `access-control` → 2. `incident-lifecycle` → 3. `incident-roles`, `incident-timeline`, `action-item` → 4. `incident-visibility` → 5. `integration-resilience` → 6. `slack-integration`, `jira-integration`

Project skills in `.claude/skills/` drive the workflow: `create-module` scaffolds module docs, and `build-module` implements one module. There are also review skills (`code-quality-review`, `ui-review`, `ux-review`, `performance-review`).

`build-module` conventions to follow:
- One module per invocation. Do not start a module until every module it depends on has `state: done` in its `docs/modules/<dep>/build-status.md`.
- The module's own `build-status.md` is the claim and progress record. Never edit another module's `build-status.md` or code.
- Follow `design.md` exactly. Record any deviation under a "Deviations" heading in `design.md`.
- Tick tasks in `tasks.md` only with evidence (passing checks). Write the `test.md` TC-n tests alongside the code.
- Put code under a per-module area (e.g. `src/modules/<module-name>/`). Shared files (route registry, app entry, migration index, config) get minimal, append-only edits, and migrations get module-prefixed names.

## Cross-module architecture (read several design docs to see this)

Modules talk only through the interfaces in their `design.md` "API / interfaces" sections:

- **access-control** supplies identity and global role (Admin / Responder / Stakeholder) to everyone, via the `requireRole` guard and `lookupUsers`/`getUser`. It depends on no other module. The Incident Commander (IC) is a **per-incident** role, not a global one.
- **incident-lifecycle** owns the incident record, severities, the service catalog, the append-only `incident_change` audit, and a **transactional outbox**. Incident write, audit row, and outbox row commit in one transaction. A worker delivers events after commit with retry/backoff, so consumer failure never affects the write. It exposes `isCommander(incidentId, userId)`. It stores `commander_id`, but once `incident-roles` exists that module is the **only writer** of `commander_id`.
- **Event bus pattern:** `incident-timeline`, `slack-integration`, `jira-integration`, and `integration-resilience` consume outbox events. Event schema is `{eventId, type, incidentId, actorId?, at, payload}`. Consumers must be idempotent by `eventId`. Producers include lifecycle, roles, action-item, and the integrations themselves.
- **integration-resilience** is the shared async delivery layer (retry/backoff, "sync failed", manual retry, failure logged to the timeline). The Slack and Jira modules implement its adapter contract. Slack/Jira failure must never block or fail a core incident action (FR-40, NFR-9).
- **incident-visibility** is read-only. It aggregates data from lifecycle, roles, timeline, and action-item read APIs. Until roles and timeline are built it falls back to `commander_id` and an empty responder list.
- **action-item** owns items and statuses. Jira interacts via `getItemForSync`, `recordSyncResult`, `applyExternalStatus`, and `listLinked`.

## Invariants to preserve (from requirements)

- Timeline entries and audit logs are append-only. There are no deletes, and corrections are new entries that reference the old one. Incidents are never hard-deleted (archive only).
- Role checks are enforced server-side on every API call (NFR-5). All writes are attributed to the acting user.
- Timestamps are stored in UTC. Integration secrets come from env or a secret store and never appear in code, logs, or the UI.
- Incident edits and state changes use optimistic locking (`version`), with 409 on a stale version.
