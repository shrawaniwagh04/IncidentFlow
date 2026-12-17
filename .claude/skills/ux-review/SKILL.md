---
name: ux-review
description: Review user flows and interaction design for usability - task clarity, navigation, feedback, error handling, forms, copy, accessibility and cognitive load. Use when the user asks for a UX review, usability review, flow review, or heuristic evaluation.
---

# UX Review

Evaluate how a user **accomplishes tasks**, not how pixels look (that's `ui-review`). Target: the argument given (feature, flow, route, or files); otherwise infer from the current git diff.

## Process
1. State the user, their goal, and the flow under review in one or two lines. For this project, consider the incident-response context: users are often stressed, time-pressured, and need fast, unambiguous actions.
2. Walk the flow step by step from code (routes, components, copy) and, if runnable, in the app (use the `run` skill). Count clicks/steps to complete the primary task.
3. Evaluate against the heuristics below.

## Heuristics
- **Clarity of purpose**: each screen has one obvious primary action; labels say what happens.
- **Visibility of status**: loading, progress, saved/sent confirmation, current state of an incident/item always visible.
- **Feedback & errors**: errors say what happened and how to fix it, inline near the field, preserve user input; no dead ends.
- **User control**: undo, cancel, back, confirm for destructive actions (not for routine ones); no data loss on navigation.
- **Efficiency**: minimal steps, sensible defaults, keyboard shortcuts, bulk actions, search/filter for lists.
- **Forms**: only necessary fields, proper input types, validation timing, clear required/optional, autofocus, tab order.
- **Navigation & IA**: predictable location, breadcrumbs/active state, consistent naming across screens.
- **Content & copy**: plain language, consistent terminology, actionable button text, helpful empty states.
- **Cognitive load**: progressive disclosure, grouping, limited choices, no jargon.
- **Accessibility**: keyboard-only completion, screen-reader announcements for dynamic updates, focus management on modals/route changes.
- **Edge cases**: first-use, no data, many items, slow/offline network, permission denied, concurrent edits.

## Output
1. **Flow summary** (steps, friction points)
2. **Findings** ranked by impact (Critical / Major / Minor), each with: where, the user problem, and a specific recommendation
3. **Quick wins** (< 1 hr each)
4. **Open questions** that need real user data or product decisions

Don't edit files unless asked.
