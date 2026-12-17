---
name: create-module
description: Create a new, self-contained module from a requirement, scaffolding a folder with spec.md, design.md, plan.md, tasks.md and test.md. Use when the user asks to create, add, scaffold or plan a new module/feature/domain area (e.g. "create a module for incident timeline", "new module: action items").
---

# Create Module

Turn a requirement into a **separate module folder** containing five linked Markdown documents. Each module is independent: it has its own spec, design, plan, tasks and tests, and refers to other modules only through stated interfaces.

Argument: the requirement (free text, a requirement ID such as `FR-12`, or a path). If empty, ask for the module name and goal.

## Process
1. **Gather context** (read, don't ask, when answerable):
   - `docs/discovery/requirements.md` and any existing `docs/modules/*` to reuse terminology, FR IDs, personas and avoid overlap.
   - Existing code/conventions (stack, folder layout, test framework) so design and tasks fit the project.
2. **Clarify only blockers**: if the module's goal, boundary or primary user is unclear, ask at most 3 short questions; otherwise state assumptions in `spec.md` under "Assumptions / Open questions".
3. **Name the module**: kebab-case, singular noun for the capability (e.g. `incident-timeline`). Create `docs/modules/<module-name>/`. If it already exists, do not overwrite: show what exists and ask whether to update or pick another name.
4. **Write the five files in order** (each builds on the previous; keep IDs traceable):
   `spec.md` -> `design.md` -> `plan.md` -> `tasks.md` -> `test.md`
5. **Cross-check traceability**: every requirement (`REQ-n`) maps to at least one design element, one task, and one test. Fix gaps before finishing.
6. **Update the index**: add a row to `docs/modules/README.md` (create it if missing) with module name, one-line purpose, status, and link.
7. **Report**: list the files created, assumptions made, and open questions. Do not start implementing code unless asked.

## File templates

Every file starts with frontmatter:
```
---
module: <module-name>
doc: spec | design | plan | tasks | test
status: draft
updated: <YYYY-MM-DD>
---
```

### spec.md — *what & why*
- **Purpose** (2-3 sentences) and **Problem / goal**
- **Users / personas** affected
- **In scope / Out of scope**
- **Requirements**: numbered `REQ-1..n`, each testable, with priority (Must/Should/Could); link source `FR-x` from discovery when applicable
- **User stories / scenarios** with acceptance criteria (Given/When/Then)
- **Non-functional requirements**: performance, security, accessibility, audit
- **Dependencies** on other modules/integrations; **Assumptions / Open questions**

### design.md — *how*
- **Overview** and boundary (what this module owns vs. consumes)
- **Architecture**: components and responsibilities; a Mermaid diagram where it helps
- **Data model**: entities, fields, relationships, constraints, indexes
- **API / interfaces**: endpoints or function contracts (method, path, request, response, errors, auth/roles)
- **Key flows**: sequence of the main scenarios, including failure paths
- **Events / integrations** produced and consumed
- **Security & permissions**, **error handling**, **observability**
- **Alternatives considered** and decisions (short ADR style)
- **Requirement mapping**: table `REQ-n -> design element`

### plan.md — *order & delivery*
- **Approach** and phases/milestones, each with goal and exit criteria
- **Sequencing & dependencies** (what blocks what, other modules)
- **Risks & mitigations**, rollout / migration / feature-flag strategy
- **Definition of done** for the module
- **Estimate** (rough, by phase) if the user wants one

### tasks.md — *work breakdown*
- Checklist grouped by phase: `- [ ] T-1 <imperative task> (REQ-1, REQ-2) [size S/M/L] [depends: T-0]`
- Tasks are small (≤ ~1 day), independently verifiable, and name the files/areas touched
- Include tasks for data migration, API, UI, permissions, docs, and tests
- Each task states its **done when** condition if not obvious

### test.md — *verification*
- **Test strategy**: levels (unit / integration / e2e / manual), tools, test data, environments
- **Test cases** table: `TC-n | REQ | scenario | steps | expected result | type | priority`
- Cover happy path, validation, permissions per role, edge cases, failure/error paths, concurrency, and non-functional checks
- **Traceability matrix**: `REQ-n -> TC-n, T-n`
- **Exit criteria** (coverage, pass rate, no open Sev1/2 defects)

## Rules
- Keep documents concise and specific to the requirement; no filler or generic boilerplate.
- Use consistent IDs (`REQ-`, `T-`, `TC-`) across files so they can be linked.
- Don't invent requirements beyond the input; put uncertain ones under Open questions.
- One module per invocation; if the requirement spans several capabilities, propose a split and create each as its own module.
- Never overwrite existing module docs without confirmation.
