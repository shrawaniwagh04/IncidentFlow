---
name: performance-review
description: Review code for performance problems - rendering, bundle size, network, database queries, algorithmic complexity, memory and caching. Use when the user asks for a performance review, optimization pass, slow page/API investigation, or bundle/query audit.
---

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
