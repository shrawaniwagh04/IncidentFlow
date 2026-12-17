# Session 3: Module creation skill with spec files

- Session ID: 84a2b417-455b-456d-b92a-bf077cdc38b0
- Started (UTC): 2026-12-17T11:07:44.510Z

## User

create an skill for creating an module which willl create an seprate module based on the requirnment each module should have spec,desgin , plan , task, test md files

- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow" && ls -a && ls -R docs .claude 2>/dev/null | head -40
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow" && head -30 .claude/skills/ux-review/SKILL.md && head -40 docs/discovery/requirements.md
- _tool: Bash_ cd "/Users/coditas/Desktop/Incident Flow/IncidentFlow" && mkdir -p .claude/skills/create-module && cat > .claude/skills/create-module/SKILL.md <<'EOF'
## Claude

I created the `create-module` skill at [.claude/skills/create-module/SKILL.md](.claude/skills/create-module/SKILL.md). I haven't run it yet.

You invoke it with something like `/create-module incident timeline`. You can also pass a requirement ID such as `FR-12`, or just ask in plain words to create a new module.

When it runs, the skill:
1. Reads `docs/discovery/requirements.md` and any existing modules, so it reuses their terms and IDs.
2. Asks at most three questions, and only if the module's goal or boundary is unclear. Otherwise it records its assumptions in the spec.
3. Creates `docs/modules/<module-name>/` with five files, written in this order:
   - **`spec.md`:** purpose, scope, numbered requirements (`REQ-n`), acceptance criteria, non-functional requirements, and open questions.
   - **`design.md`:** architecture, data model, API contracts, key flows, security, and a table mapping each `REQ-n` to a design element.
   - **`plan.md`:** phases, dependencies, risks, rollout, and definition of done.
   - **`tasks.md`:** a checklist of small tasks (`T-n`), each linked to its requirements and dependencies.
   - **`test.md`:** test strategy, test cases (`TC-n`), and a traceability matrix.
4. Checks that every requirement has at least one design element, task, and test case.
5. Adds the module to an index at `docs/modules/README.md`.

It never overwrites an existing module without asking. If the requirement covers several capabilities, it proposes splitting them into separate modules.

I chose `docs/modules/` and the IDs `REQ-`, `T-`, and `TC-` myself. If you'd rather put modules somewhere else, or want different file names, say so and I'll change them.

