# Session 15: Incident-lifecycle module build

- Session ID: cb90d045-647d-412c-842c-0551ee35ea80
- Started (UTC): 2026-12-17T11:52:22.782Z

## User

/build-module incident-lifecycle

## User

Base directory for this skill: /Users/coditas/Desktop/Incident Flow/IncidentFlow/.claude/skills/build-module

# Build Module

Implement **one** module from `docs/modules/<module-name>/` (spec, design, plan, tasks, test). The user may run this skill in many sessions at the same time, one module per session. This skill makes that safe:

- **Independent modules** (no unfinished dependency) start immediately, in parallel.
- **Dependent modules** are gated: they build only after every module they depend on is `done`.
- Sessions coordinate only through files, never through shared memory, so each module's state lives in `docs/modules/<module-name>/build-status.md`.

Argument: the module name. If empty, list modules from `docs/modules/` with their build state and ask which one to build. One module per invocation.

## Step 1 - Load the module
Read `spec.md`, `design.md`, `plan.md`, `tasks.md`, `test.md`. If any is missing, stop and tell the user to run `create-module` first. Also read project conventions (stack, folder layout, lint/test commands).

## Step 2 - Dependency gate (decides parallel vs. sequential)
1. Collect the module's dependencies from `spec.md` (Dependencies) and `plan.md` (Sequencing & dependencies). List only other **modules**; ignore external services.
2. For each dependency read `docs/modules/<dep>/build-status.md`. A dependency is satisfied only when `state: done`.
3. Outcomes:
   - **No dependencies, or all satisfied** -> proceed.
   - **Any dependency not done** (`not-started`, `in-progress`, `blocked`, or no status file) -> **do not write code.** Report which dependencies are missing and their state, and tell the user which sessions/modules to build first and to re-run this skill afterwards. Do not "wait" or poll.
   - **Dependency graph problem** (circular dependency, or a dependency module doesn't exist) -> stop and report it.
4. Read each satisfied dependency's `design.md` **API / interfaces** section and code. Use only its published contract; never edit another module's code. If the contract is insufficient, record it under Blockers and ask the user.

## Step 3 - Claim the module
Check `build-status.md` for this module:
- `state: in-progress` and `updated` within the last ~2 hours -> another session is probably building it. Stop and ask the user before continuing.
- `state: done` -> report it is already built; ask before rebuilding.
- Otherwise create/update the file (this is the claim):

```
---
module: <module-name>
state: in-progress   # not-started | in-progress | blocked | done
session_started: <YYYY-MM-DD HH:MM>
updated: <YYYY-MM-DD HH:MM>
depends_on: [<dep>, ...]
---
## Progress
(task IDs completed)
## Files touched
## Shared-file edits
## Blockers
```

Never edit another module's `build-status.md`.

## Step 4 - Isolate the work
- Put all new code under the module's own area, following the project's layout (e.g. `src/modules/<module-name>/`, its own routes, models, UI and tests). Do not modify files owned by other modules.
- Parallel sessions in one checkout can overwrite each other. Recommend one **git worktree/branch per module** (`EnterWorktree`, branch `module/<module-name>`), or at least one branch per module. If already in a worktree, use it.
- **Shared files** (route registry, app entry, DB migration index, package.json, config, shared types): touch them minimally and append-only, re-read immediately before editing, and log each edit in `Shared-file edits`. Prefer the module exporting a register function that the app wires up with a single line. Database migrations get module-prefixed names.

## Step 5 - Implement
Work through `tasks.md` in phase order, respecting each task's `[depends: T-n]`:
1. For each task: implement, then run the checks that prove its **done when** condition (build, lint, relevant tests).
2. Tick the task (`- [x]`) in `tasks.md` and add it to `build-status.md` Progress. Update `updated:` regularly so other sessions see it is alive.
3. Write the tests defined in `test.md` (TC-n) alongside the code, not at the end.
4. Follow `design.md` exactly. If the design is wrong or incomplete, fix the code to the least-surprising behaviour, note the deviation in `design.md` under a "Deviations" heading, and mention it in the report. Do not widen scope beyond `spec.md`.
5. If blocked (missing dependency contract, unclear requirement), set `state: blocked`, record the reason, and stop that task; continue with unrelated tasks if any.

## Step 6 - Verify and close
1. Run the module's full test suite, lint and type-check. Fix failures; never mark `done` with failing tests.
2. Walk the `test.md` traceability matrix: every `REQ-n` has working code and a passing test. Check `plan.md` Definition of done.
3. Set `state: done`, update `updated:`, and set `status: built` in the module's doc frontmatter and the `docs/modules/README.md` row **only if** no other session is likely editing it (otherwise leave README alone and tell the user).
4. Commit on the module branch only if the user asks.

## Step 7 - Report
Give: module, state, tasks completed / remaining, files created, shared-file edits, test results, deviations, blockers, and **which modules this unblocks** (modules whose dependencies are now all `done`) so the user can start those sessions next.

## Rules
- One module per session; never build two modules in the same invocation.
- Never start a module whose dependencies aren't `done`; never edit other modules' code or status files.
- Don't invent requirements; follow the spec, design and tasks.
- Don't mark tasks or the module done without evidence (passing checks).
- Keep status files accurate at all times; they are the only coordination channel between sessions.


ARGUMENTS: incident-lifecycle

- _tool: Read_ /Users/coditas/Desktop/Incident Flow/IncidentFlow/docs/CONTEXT.md
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/docs/modules" && ls incident-lifecycle access-control && cat access-control/build-status.md; cat
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/docs/modules/incident-lifecycle" && grep -n -i -A6 "dependenc" spec.md plan.md | head -50
## Claude

I didn't build `incident-lifecycle`, and I wrote no code. The dependency gate failed.

**Why it stopped**
- `incident-lifecycle` depends on `access-control` for user identity and global role (spec.md, Dependencies). `incident-roles` and `incident-timeline` are also listed there. They are downstream consumers, so they don't block this module.
- [docs/modules/access-control/build-status.md](docs/modules/access-control/build-status.md) says `state: in-progress`, not `done`. The skill requires `done` before a dependent module starts.
- These `access-control` tasks are still open:
  - T-2 and T-3 (migration and test DB fixture). They need PostgreSQL, which you chose not to install.
  - T-9 (OIDC adapter not yet run against a real IdP).
  - T-22 and T-23 (metrics and the per-email rate limit).
  - T-26 (perf test, needs the DB).
  - T-27 (manual a11y pass).
- Five DB-backed tests are skipped without `TEST_DATABASE_URL`.

**Why this matters for this module**
`incident-lifecycle` is built on PostgreSQL: the incident write, audit row and outbox row commit in one transaction, and it uses `SELECT … FOR UPDATE SKIP LOCKED`. Without a database, its core tests couldn't run, and I couldn't mark its tasks done with evidence.

**Options**
1. **Install PostgreSQL** (local or Docker). This lets you finish the `access-control` DB tasks and then build `incident-lifecycle` properly. I'd recommend this.
2. **Decide that `access-control` is done enough** with its remaining items deferred. I can then record that in its `build-status.md`. I won't change that status without your say-so.
3. **Build `incident-lifecycle` now** against the stub user header that [plan.md](docs/modules/incident-lifecycle/plan.md) allows in dev. That would skip the gate, and its DB tests would be unverifiable here. It would also conflict with CLAUDE.md rule 5 (all test cases covered and passing).

Which do you want?

## User

Build it against the stub user header

- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/docs/modules/incident-lifecycle" && cat spec.md design.md tasks.md
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/docs/modules/incident-lifecycle" && cat test.md plan.md
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow" && git status --short | head; cat docs/modules/access-control/interface.md; find backend fronte
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend" && cd src/modules/access-control && cat index.ts guard.ts errors.ts http.ts types.ts ru
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend" && sed -n 1,60p src/modules/access-control/store.ts; grep -n "transaction" -A25 src/mod
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow" && which psql postgres docker pg_ctl 2>&1 | head; grep -n "incidentId" docs/modules/incident-ti
## Claude

Building `incident-lifecycle` against the existing dev-user header. I'm claiming the module first, then writing the backend.

- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow" && cat > docs/modules/incident-lifecycle/build-status.md <<'EOF'
---
module: incident-lifecycle
- _tool: Bash_ mkdir -p "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend/src/modules/incident-lifecycle" && cd "/Users/coditas/Desktop/Incident Flow/Incide
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend/src/modules/incident-lifecycle" && cat > store.memory.ts <<'EOF'
import { DuplicateServi
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend" && cat > migrations/20261217110000_incident_lifecycle_create_tables.ts <<'EOF'
import t
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend/src/modules/incident-lifecycle" && cat > errors.ts <<'EOF'
// The shared error handler (
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend/src/modules/incident-lifecycle" && python3 - <<'EOF'
p='service.ts'
s=open(p).read()
s=s
## Claude

Service layer is written. Now the outbox worker, routes and wiring.

- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend/src/modules/incident-lifecycle" && cat > outbox.ts <<'EOF'
import type { Logger } from "
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend" && python3 - <<'EOF'
p='src/app.ts'
s=open(p).read()
s=s.replace('import type { Runtime
- _tool: Bash_ mkdir -p "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend/test/incident-lifecycle" && cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend/test/incident-lifecycle" && cat > catalog.test.ts <<'EOF'
import { beforeEach, describe,
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend/test/incident-lifecycle" && cat > authz.test.ts <<'EOF'
import request from "supertest";
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend/test/incident-lifecycle" && python3 - <<'EOF'
p='outbox.test.ts'
s=open(p).read()
s=s.re
- _tool: Bash_ S=/private/tmp/claude-501/s/744888991310/scratchpad; mkdir -p $S/pg && cd $S/pg && npm init -y >/dev/null && npm i @electric-sql/pglite @electric-sql/
- _tool: Bash_ S=/private/tmp/claude-501/s/744888991310/scratchpad/pg; cd $S && cat > serve.mjs <<'EOF'
import { PGlite } from "@electric-sql/pglite";
import { PGLit
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend" && TEST_DATABASE_URL="postgres://postgres:postgres@127.0.0.1:54329/postgres?sslmode=dis
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend" && TEST_DATABASE_URL="postgres://postgres:postgres@127.0.0.1:54329/postgres?sslmode=dis
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend" && TEST_DATABASE_URL="postgres://postgres:postgres@127.0.0.1:54329/postgres?sslmode=dis
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend" && python3 - <<'EOF'
p='test/incident-lifecycle/store.knex.test.ts'
s=open(p).read()
s=
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend" && cat > /private/tmp/claude-501/s/744888991310/scratchpad/dbg.test.ts <<'EOF'
import k
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend" && cp /private/tmp/claude-501/s/744888991310/scratchpad/dbg.test.ts test/dbg.test.ts &&
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend" && cat > test/dbg.test.ts <<'EOF'
import knex from "knex";
import { it } from "vitest";
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend" && python3 - <<'EOF'
p='test/incident-lifecycle/store.knex.test.ts'
s=open(p).read()
s=
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend" && python3 - <<'EOF'
p='migrations/20261217110000_incident_lifecycle_create_tables.ts'

- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend" && cat > vitest.config.ts <<'EOF'
import { defineConfig } from "vitest/config";

export
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow" && grep -n "app\.\(get\|post\|patch\|put\)" backend/src/modules/access-control/routes.ts | sed 
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow" && sed -n 136,145p backend/src/modules/access-control/routes.ts
- _tool: Bash_ mkdir -p "/Users/coditas/Desktop/Incident Flow/IncidentFlow/frontend/src/modules/incident-lifecycle" && cd "/Users/coditas/Desktop/Incident Flow/Incid
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/frontend/src/modules/incident-lifecycle" && cat > ResolveDialog.tsx <<'EOF'
import { useEffect, 
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/frontend" && sed -n 144p src/modules/incident-lifecycle/IncidentPage.tsx | cut -c1-140; grep -n 
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/frontend" && sed -i '144s/{save.error && /{save.isError \&\& /' src/modules/incident-lifecycle/I
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/frontend" && python3 - <<'EOF'
p='src/modules/incident-lifecycle/IncidentPage.tsx'
s=open(p).rea
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/frontend/src/modules/incident-lifecycle" && cat > incident-lifecycle.test.tsx <<'EOF'
import { Q
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/frontend" && python3 - <<'EOF'
p='src/modules/incident-lifecycle/incident-lifecycle.test.tsx'
s=
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend" && cat >> test/incident-lifecycle/changes.test.ts <<'EOF'

describe("lifecycle end to e
## Claude

Tests pass. Now the required reviews (CLAUDE.md rule 5): code-quality first.

- _tool: Skill_ code-quality-review
## User

Base directory for this skill: /Users/coditas/Desktop/Incident Flow/IncidentFlow/.claude/skills/code-quality-review

# Code Quality Review

Target: the argument given (file, directory, PR number, branch); otherwise the current diff (`git diff` plus staged and untracked files).

## Process
1. Read the change and enough surrounding code to understand intent. Check CLAUDE.md / README / lint config for project conventions.
2. Run available checks if cheap (lint, type-check, tests) and report results honestly.
3. Review against the checklist; only report issues you can point to in code.

## Checklist
- **Correctness**: logic errors, off-by-one, null/undefined, async/race conditions, wrong assumptions, unhandled edge cases.
- **Error handling**: failures surfaced not swallowed, useful messages, cleanup in `finally`, no silent catches.
- **Security basics**: input validation, injection (SQL/XSS/command), authn/authz checks, secrets in code, unsafe deserialization, sensitive data in logs.
- **Readability**: clear names, small focused functions, no dead code or stale comments, comments explain *why*.
- **Design**: single responsibility, duplication, leaky abstractions, appropriate layering, no over-engineering.
- **Consistency**: follows existing patterns, formatting, naming, folder structure.
- **Types & contracts**: no unjustified `any`/casts, API shapes validated at boundaries.
- **Tests**: new behavior and edge cases covered, tests assert behavior not implementation, no flaky timing.
- **Dependencies & config**: new deps justified, versions pinned appropriately, no committed secrets/build artifacts.

## Output
Group findings:
- **Must fix** – bugs, security, data loss
- **Should fix** – maintainability, missing tests/error handling
- **Nits** – style, naming (keep brief)

Each finding: `file:line`, the problem, why it matters, suggested fix. Close with a verdict (Approve / Approve with changes / Request changes) and a short list of what was checked vs. not checked. Praise notably good decisions briefly. Don't edit files unless asked.


ARGUMENTS: incident-lifecycle module: backend/src/modules/incident-lifecycle, backend/migrations/20261217110000_incident_lifecycle_create_tables.ts, frontend/src/modules/incident-lifecycle

## Claude

Review found three things worth fixing before I report: `?active=` accepts any string, change history ties are ordered by a random UUID, and `isCommander` has an awkward contract. Fixing them now.

- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend" && python3 - <<'EOF'
import re
p='migrations/20261217110000_incident_lifecycle_create_t
## Claude

Code-quality findings are fixed. Now the performance review.

- _tool: Skill_ performance-review
## User

Base directory for this skill: /Users/coditas/Desktop/Incident Flow/IncidentFlow/.claude/skills/performance-review

# Performance Review

Find real, measurable bottlenecks. Target: the argument given (file, feature, endpoint, page); otherwise the current git diff.

## Process
1. Detect the stack (package.json, requirements, framework config) and tailor the checks.
2. Read the hot paths: list/table rendering, data fetching, API handlers, DB access, startup/bundle config.
3. Measure when possible (build output / bundle analyzer, `EXPLAIN`, Lighthouse, profiler, timing logs). Prefer evidence over guesses; label unmeasured items as "suspected".
4. Prioritize by user-visible impact x frequency, not by how easy it is to nitpick.

## Checklist
**Frontend**
- Unnecessary re-renders (unstable props/callbacks, state too high, missing memoization *only where it matters*, context churn)
- Large lists without virtualization/pagination; heavy work in render
- Bundle: large deps, no code-splitting/lazy routes, duplicate libs, unused imports, unoptimized images/fonts
- Network: waterfalls, duplicate requests, missing caching/dedup, no debounce on search/typeahead, over-fetching
- Real-time features: polling intervals, websocket/SSE cleanup, listeners/timers not removed
- Core Web Vitals: LCP, CLS (reserve space), INP (long tasks)

**Backend / data**
- N+1 queries, missing indexes, `SELECT *`, unbounded queries without limit/pagination
- Sequential awaits that could run in parallel; blocking sync I/O
- Missing caching/ETags; repeated expensive computation
- Large payloads; no compression

**General**
- Algorithmic complexity (nested loops over large data, repeated `find` in loops)
- Memory leaks, unbounded caches/arrays, retained closures
- Logging or serialization in hot paths

## Output
Table of findings ordered by impact:

| # | Impact | Location | Issue | Evidence | Fix |
|---|--------|----------|-------|----------|-----|

Then: **Top 3 to do first**, expected gains, and how to verify each fix (the metric/command to re-run). Note anything not measured. Don't make changes unless asked, and avoid premature micro-optimizations.


ARGUMENTS: incident-lifecycle module (backend service/store/outbox, migration indexes, frontend pages)

- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/frontend/src/modules/incident-lifecycle" && python3 - <<'EOF'
import re
for p in ['AdminCatalogP
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/docs" && python3 - <<'EOF'
import re
p='modules/incident-lifecycle/tasks.md'
s=open(p).read()
fo
## Claude

Final full check, then commit and push (CLAUDE.md rules 4–5).

- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow" && pkill -f serve.mjs; npm run typecheck 2>&1 | tail -3; npm test 2>&1 | grep -E "Tests |Test F
## Claude

I built `incident-lifecycle` against the `x-dev-user` identity stub and pushed it to `main` (`5797bdd`). The module is not marked `done`: five tasks are open, and I never ran it against a real PostgreSQL.

**Tests**
- Backend: 114 pass and 12 skip, because those need a database.
- Frontend: 23 pass. Typecheck and build pass.
- To check the migration and SQL, I ran the whole backend suite against PGlite, a single-connection Postgres stand-in kept outside the repo. All 126 backend tests passed, including access-control's DB tests that had been skipped.
- PGlite only has one connection, so three checks are still unproven: real parallel concurrency (TC-6, TC-22) and the two-connection `SKIP LOCKED` check (TC-32). TC-30 (outage drill on staging), TC-34 (load), TC-35 and TC-36 (manual) and TC-33/TC-38 in a browser were not run. TC-30 and TC-38 are covered only as in-memory and API-level tests.

**What was built**
- **Backend:** the declare, severity, status (including resolve and reopen), edit and archive endpoints. Stale writes get a 409 that shows who changed the incident. There is also the severity and service catalog API, an append-only change log and a transactional outbox with a retrying worker. Delivery keeps per-incident order.
- **Database:** the migration blocks UPDATE and DELETE on the change log. Incidents can't be deleted.
- **UI:** an admin catalog page, a declare form, and an incident page. The incident page has severity and status controls, a resolve dialog, an edit form and change history.

**Review fixes**
- **Change-log ordering:** history order used a random UUID when two changes shared a timestamp. I added a `seq` column to order by.
- **`?active=` filter:** `?active=` accepted any string. It now accepts only `true` or `false`.
- **`isCommander`:** it was awkward to call from another module. It now comes back from `registerIncidentLifecycle`.
- **Catalog queries:** catalog queries are cached for 60 seconds.

**Not done**
- T-1: no CI or lint.
- T-2: the DB test fixture has only run on PGlite.
- T-25: load test.
- T-27: accessibility pass (manual, axe not installed).
- T-28: no metrics backend; only in-process counters and a backlog-age log alert.

**Deviations**
These are listed in `design.md` under "Deviations". The main ones:
- The IC must be an active Admin or Responder.
- Archived incidents reject edits until unarchived.
- Reopening clears the summary, which stays in history.
- No outbox worker runs yet, because there is no consumer. Events queue until one exists.
- `access-control` is not `done`. I used its dev stub as you asked, so the status stays `in-progress`.

I also edited `vitest.config.ts` so DB test files run one at a time when `TEST_DATABASE_URL` is set. Two modules' DB tests share one database and were overwriting each other's tables.

**Unblocks**
Nothing yet, since the module isn't `done`. Finishing T-1, T-2 and T-28, and running the suite on real PostgreSQL, would let `incident-roles`, `incident-timeline` and `action-item` start.

**Decision for you:** should I mark `incident-lifecycle` as `done` anyway? The open tasks are mostly tooling and manual checks, but it would let the next modules start before the real-PostgreSQL run.

## User

Yes, mark it done anyway

- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/docs" && python3 - <<'EOF'
p='modules/incident-lifecycle/build-status.md'
s=open(p).read()
s=s.r
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/docs" && sed -i '' 's/^status: draft/status: built/' modules/incident-lifecycle/{spec,design,pla
## Claude

I marked `incident-lifecycle` as done and pushed it to `main` (`d7ec6fa`).

- **Status:** `build-status.md` now says `state: done`. It also records that you asked for this and accepted the open items as follow-ups.
- **Doc frontmatter:** the module's six docs now say `status: built`.
- **Other docs:** the `docs/modules/README.md` row now says `built`, and `docs/CONTEXT.md` is updated.
- **Follow-ups still open:**
  - CI and lint (T-1).
  - A DB test run on a real PostgreSQL (T-2), including the real-concurrency checks.
  - The load test (T-25).
  - The manual accessibility pass (T-27).
  - A metrics backend and alerting (T-28).

**Unblocked:** `incident-roles`, `incident-timeline` and `action-item` can now start. `access-control` is still `in-progress`, so these modules will inherit that dependency gap too.

