---
name: code-quality-review
description: Review code for correctness, readability, maintainability, error handling, security basics, test coverage and consistency with project conventions. Use when the user asks for a code review of files, a diff, or a PR and wants a quality checklist beyond bug-hunting.
---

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
