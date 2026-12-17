# Session 24: Incident-visibility module build

- Session ID: 427358cd-7561-4ac2-b74d-c9c7128afeea
- Started (UTC): 2026-12-17T12:20:16.072Z

## User

/build-module incident-visibility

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


ARGUMENTS: incident-visibility

## Claude

I'll start by reading the project context and the module docs.

- _tool: Read_ /Users/coditas/Desktop/Incident Flow/IncidentFlow/docs/CONTEXT.md
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/docs/modules" && ls incident-visibility && wc -l incident-visibility/* && for d in */; do echo "
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/docs/modules/incident-visibility" && cat spec.md design.md plan.md tasks.md test.md
- _tool: Read_ /Users/coditas/.claude/projects/-Users-coditas-Desktop-Incident-Flow-IncidentFlow/427358cd-7561-4ac2-b74d-c9c7128afeea/tool-results/bkkrnqv2i.txt
- _tool: AskUserQuestion_ 
## Claude

Proceeding. Let me look at the existing code I'll build on.

- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow" && git status --short | head; find backend/src backend/migrations backend/test frontend/src -ty
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend" && cat src/app.ts src/modules/incident-lifecycle/index.ts src/modules/incident-lifecycl
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend" && cat src/modules/incident-lifecycle/store.memory.ts | head -150; sed -n 1,80p src/mod
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend" && cat src/modules/incident-roles/routes.ts | head -60; cat src/modules/incident-timeli
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/backend" && sed -n 1,60p src/modules/incident-roles/store.memory.ts; cat src/modules/incident-ro
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/frontend/src/modules" && cat incident-timeline/TimelinePage.tsx incident-timeline/UpdatesPanel.t
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow" && ls node_modules/@electric-sql 2>/dev/null; ls node_modules/@electric-sql/pglite/dist 2>/dev/
## Claude

Status: I've read the docs and the code I build on, and the dependency override is confirmed. I'm now writing the claim file, then the backend, then the UI.

- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow" && cat docs/modules/incident-roles/build-status.md | head -40; cat docs/modules/incident-roles/
## Claude

Writing the claim file.

- _tool: Write_ /Users/coditas/Desktop/Incident Flow/IncidentFlow/docs/modules/incident-visibility/build-status.md
