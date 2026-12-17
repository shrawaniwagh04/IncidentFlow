# Session 4: Build-module skill for parallel builds

- Session ID: 3373dee8-cacc-4aaf-b0f2-f838d41fa253
- Started (UTC): 2026-12-17T11:09:21.118Z

## User

create an skilll called build-module which will implemnt the changes based on the plan and tasks i will be build the module parallley in the different sessions so make sure the indpendent moudle can be build paralley and the dependent should be execulted in sequence

- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow"; ls -a .claude .claude/skills .claude/skills/* docs 2>/dev/null | head -50; cat .claude/skills/
- _tool: Write_ /Users/coditas/Desktop/Incident Flow/IncidentFlow/.claude/skills/build-module/SKILL.md
## Claude

I created the `build-module` skill at [.claude/skills/build-module/SKILL.md](.claude/skills/build-module/SKILL.md). I haven't run it yet.

**How parallel and sequential builds work**
- **Dependency check:** the skill reads the module's `spec.md` and `plan.md` to find which other modules it depends on. It then reads each of those modules' `build-status.md`.
- **Independent modules:** if there are no dependencies, or every dependency has `state: done`, the build starts straight away. You can run these in separate sessions at the same time.
- **Dependent modules:** if any dependency isn't `done`, the session writes no code. It reports which modules to build first and what state they're in. You re-run the skill once those are finished.
- **Bad dependency graphs:** a circular dependency, or a dependency on a module that doesn't exist, makes the skill stop and report it.
- **Status files:** each session keeps its own `docs/modules/<module>/build-status.md`, which holds the state, progress, files touched and blockers. Sessions coordinate only through these files and never edit each other's.
- **Claiming a module:** a session marks its module `in-progress` before starting. A second session on the same module is stopped if the status is under about two hours old, or if the module is already `done`.
- **Isolation:** the skill keeps code inside the module's own folder and recommends one git worktree and branch per module (`module/<name>`). Shared files like route registries or `package.json` get minimal append-only edits, each logged in the status file.

**What it does once it starts**
- It works through `tasks.md` in order, respecting each task's `[depends: T-n]`.
- It writes the `test.md` tests alongside the code and ticks tasks off as they pass their checks.
- It runs the full tests, lint and type-check before marking the module `done`. It won't mark `done` while anything fails.
- It ends with a report that lists which modules this one unblocks, so you know which session to start next.

Usage is `/build-module <module-name>`, with one module per session.

The "in progress for under two hours" rule is my own choice, so adjust it if your builds run longer. The skill assumes `create-module` produced the module docs, so it stops if any of the five files is missing.

