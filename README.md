# Incident Flow

Incident Flow is a single-tenant internal web app and REST API for coordinating production incidents. It covers declaring and managing incidents, per-incident roles, an append-only timeline, stakeholder updates and action items. It integrates with Slack and Jira Cloud. Sign-in is SSO only (Google via OIDC).

Scope is defined in [docs/discovery/requirements.md](docs/discovery/requirements.md). v1 excludes postmortem workflow, Teams, alert ingestion, a public status page, multi-tenancy and on-call paging.

## Stack

- **Backend** (`backend/`): Node.js, TypeScript, Express, Zod, Knex, PostgreSQL
- **Frontend** (`frontend/`): Vite, React, TypeScript, React Router, TanStack Query
- npm workspaces at the repo root

## Getting started

```bash
npm install
cp .env.example .env     # fill in the values; never commit .env
npm run migrate -w backend   # needs DATABASE_URL
npm run dev:api          # API on PORT (default 3000)
npm run dev:web          # Vite dev server, proxies /api to the API
```

Other commands, from the repo root:

```bash
npm run typecheck
npm run build
npm test                 # backend and frontend
npm test -w backend -- test/health.test.ts   # one backend test file
npm test -w frontend -- src/App.test.tsx     # one frontend test file
```

## Modules

Work is split into nine self-contained modules under [docs/modules/](docs/modules/README.md). Each has a spec, design, plan, tasks, test cases and review. Backend code lives in `backend/src/modules/<module>/`.

| Module | Status |
|---|---|
| access-control | in progress |
| incident-lifecycle | done |
| incident-roles | in progress |
| incident-timeline | in progress |
| incident-visibility | in progress |
| action-item, integration-resilience, slack-integration, jira-integration | not started |

Per-module progress is recorded in `docs/modules/<module>/build-status.md`.

## Documentation

- [docs/CONTEXT.md](docs/CONTEXT.md): decisions made so far, current state and open questions
- [docs/modules/README.md](docs/modules/README.md): module index and build order
- [CLAUDE.md](CLAUDE.md): working rules for Claude Code
