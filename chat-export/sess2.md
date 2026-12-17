# Session 2: Review skills for UI, code, UX, performance

- Session ID: 630b7a67-db23-4e27-8ad1-675adf6f8e84
- Started (UTC): 2026-12-17T11:06:27.009Z

## User

cretea an skilll such as UI reviwe, code review, UX review , perfomace review

## Claude

I'll create four project skills under `.claude/skills/`. The built-in `code-review` already exists, so I'm naming that one `code-quality-review` to avoid a clash.

- _tool: Write_ /Users/coditas/Desktop/Incident Flow/IncidentFlow/.claude/skills/ui-review/SKILL.md
- _tool: Write_ /Users/coditas/Desktop/Incident Flow/IncidentFlow/.claude/skills/ux-review/SKILL.md
- _tool: Write_ /Users/coditas/Desktop/Incident Flow/IncidentFlow/.claude/skills/performance-review/SKILL.md
- _tool: Write_ /Users/coditas/Desktop/Incident Flow/IncidentFlow/.claude/skills/code-quality-review/SKILL.md
## Claude

I created four project skills in `.claude/skills/`. I haven't run any of them yet.

| Skill | Command | What it reviews |
|---|---|---|
| `ui-review` | `/ui-review` | Visual consistency, spacing, typography, contrast, responsiveness, and component states. It renders the app at three widths when it can run it. |
| `ux-review` | `/ux-review` | User flows, feedback and errors, forms, copy, accessibility, and edge cases. It frames them for stressed incident responders. |
| `performance-review` | `/performance-review` | Re-renders, bundle size, network waterfalls, N+1 queries, memory leaks, and Core Web Vitals. It returns findings ranked by impact, with evidence and a way to verify each fix. |
| `code-quality-review` | `/code-quality-review` | Correctness, error handling, basic security, readability, tests, and project conventions. It ends with an approve or request-changes verdict. |

I named the last one `code-quality-review` because Claude Code already has a built-in `code-review`.

Each skill takes an optional target, for example `/ux-review the incident creation flow`. With no target, it reviews your current git diff. None of them edit files unless you ask.

The skills may not show up until you restart the session. Say if you want any of them changed.

