# Session 18: Incident-timeline module build

- Session ID: f6eac014-aea0-4345-8875-b6ba56d3123d
- Started (UTC): 2026-12-17T11:56:20.208Z

## User

/build-module incident-timeline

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


ARGUMENTS: incident-timeline

## Claude

I'll start by reading the context doc and the module's docs.

- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow" && cat docs/CONTEXT.md && ls docs/modules/incident-timeline && for d in access-control incident
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow/docs/modules/incident-timeline" && cat spec.md plan.md
## Claude

I didn't build `incident-timeline`, because the dependency gate failed. I wrote no code and changed no files.

**What the gate found**
- `incident-lifecycle` is `in-progress` in `docs/modules/incident-lifecycle/build-status.md`. It was claimed at 2026-12-17 18:00, and its progress section only says "(started)".
- `incident-timeline` needs lifecycle's outbox and event schema. The plan says it is blocked by lifecycle P4 (T-20, T-21, T-23).
- Those parts aren't built yet. The lifecycle code in the working tree is uncommitted and incomplete.
- `access-control` is also `in-progress`. It isn't a blocker on its own, since the plan allows the dev identity stub. The lifecycle build already got your OK to use that stub, and that OK doesn't extend to this module.
- `incident-roles` has no status file. It isn't a dependency of this module.

The skill says not to wait or poll, so I stopped here.

**What you can do**
1. **Recommended:** finish `incident-lifecycle` first, then re-run `/build-module incident-timeline`. After that, the review and test-case walkthrough happens and the commit and push to `main`, per CLAUDE.md.
2. Tell me explicitly to build timeline now against a fake event feed. The plan allows this for P1 ("develop P1 against a fake event feed meanwhile"). I'd then build only the phases that don't need real lifecycle events, and note this in the build status. The lifecycle outbox and event contract would still be unverified.

Which option do you want?

