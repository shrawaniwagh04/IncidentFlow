---
name: ui-review
description: Review the visual UI of changed or specified components/pages for consistency, layout, spacing, typography, color, responsiveness, accessibility and state coverage. Use when the user asks for a UI review, design review, visual QA, or "does this look right".
---

# UI Review

Review the **visual interface** (not flows or logic). Target: the argument given (file, component, page, or URL); otherwise the files in the current git diff that render UI.

## Process
1. Identify the UI files in scope (`git diff --name-only` if no target). Read them and the shared styles/tokens/theme they use.
2. If the app can be run, use the `run` skill to load the screen and inspect it at mobile (~375px), tablet (~768px) and desktop (~1280px+). Otherwise review from code and say so.
3. Check each area below and record findings with `file:line`.

## Checklist
- **Design-system consistency**: uses existing tokens/components instead of hard-coded colors, px values, fonts, one-off buttons/inputs.
- **Layout & spacing**: consistent spacing scale, alignment, no overflow/clipping, sensible max-widths, no layout shift.
- **Typography**: clear hierarchy, readable sizes (body >= 14-16px), line length and line-height, no truncation without tooltip/ellipsis handling.
- **Color & contrast**: text contrast >= 4.5:1 (3:1 large text/UI), meaning never conveyed by color alone, dark-mode parity if supported.
- **Responsiveness**: no horizontal scroll, touch targets >= 44px, tables/cards degrade gracefully.
- **States**: default, hover, focus-visible, active, disabled, loading, empty, error, success, long/short/missing content.
- **Accessibility (visual side)**: visible focus ring, semantic elements, alt text, labels tied to inputs, aria only where needed, `prefers-reduced-motion` respected.
- **Polish**: icon sizing/alignment, consistent radius/shadows, animation purposeful and < ~300ms.

## Output
Group by severity:
- **Blocker** – broken layout, unreadable, inaccessible
- **Major** – inconsistent with design system, missing states
- **Minor** – polish/nits

For each: location, what's wrong, concrete fix (a code snippet when short). End with a 2-3 line summary and what you could not verify (e.g. not rendered in a browser). Do not edit files unless asked.
