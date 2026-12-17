---
module: incident-visibility
doc: test
status: draft
updated: 2026-12-17
---

# Incident Visibility — Test

## Strategy
- **Unit:** sort/rank logic, filter parsing/validation, URL-state codec, refresh controller (fake timers), relative-time formatting.
- **Integration:** API with seeded DB (200 incidents): filters, search, pagination, ETag/304, authz.
- **Component/E2E (browser):** dashboard, list, detail, live updates using two sessions; network throttling/offline simulation.
- **Accessibility:** axe in CI, manual keyboard-only, screen reader (VoiceOver/NVDA), 200% zoom, reduced motion.
- **Non-functional:** load (k6 or similar), responsive checks at 375/768/1280.
- **Data:** seed from T-6; users: Admin, IC-Responder, other Responder, Stakeholder; stubbed timeline/people/actions APIs with failure injection.
- **Environments:** CI (ephemeral DB), staging.

## Test cases
| TC | REQ | Scenario | Steps | Expected | Type | Pri |
|---|---|---|---|---|---|---|
| TC-1 | 1 | Dashboard order | Seed SEV2 old, SEV1 new, SEV2 new | SEV1, SEV2 old, SEV2 new | Integration | P1 |
| TC-2 | 1 | Active excludes resolved and archived | Seed mix | Only non-resolved, non-archived listed | Integration | P1 |
| TC-3 | 1 | Row content | Open dashboard | ID, title, severity, status, services, IC, age (time since last update) shown | E2E | P1 |
| TC-4 | 2 | Recent resolved window and cap | Seed resolved 3 d, 10 d, 25 items | Only ≤ 7 d, newest first, max 20, link to list | Integration | P1 |
| TC-5 | 3 | Single filters | Apply each of status, severity, service, IC, date range | Only matching rows | Integration | P1 |
| TC-6 | 3 | Combined and multi-select filters | status=[A,B] + severity=SEV1 + service | AND across fields, OR within a field | Integration | P1 |
| TC-7 | 3 | Invalid filter value | `status=bogus`, `from>to` | 400 with field errors | Integration | P1 |
| TC-8 | 4 | Search by ID | `INC-123`, `123` | The exact incident first/only | Integration | P1 |
| TC-9 | 4 | Search title/description partial, case-insens. | `timeout`, `TimeOut` | Same matching set | Integration | P1 |
| TC-10 | 4 | Search + filters | q + status | Intersection | Integration | P2 |
| TC-11 | 4 | Search input safety | `'; DROP`, `<script>`, 101 chars | Safe results/400; escaped output | Integration | P1 |
| TC-12 | 5 | Pagination and sort | pageSize 25, sort severity, `-declared_at` | Correct pages, totals, stable order | Integration | P2 |
| TC-13 | 5 | URL state | Set filters, copy URL, reload/open in new tab | Same view restored | E2E | P1 |
| TC-14 | 6 | Archived hidden by default | Seed archived | Not in dashboard/list | Integration | P2 |
| TC-15 | 6,11 | includeArchived | Admin vs Responder | Admin sees archived; others 403/ignored | Integration | P2 |
| TC-16 | 7 | Detail shows everything | Open incident with full data | All sections present with correct values incl. severity description, resolution summary | E2E | P1 |
| TC-17 | 7 | Unknown ID | Open `INC-9999` | 404 page with link back | E2E | P2 |
| TC-18 | 8 | One section fails | Make timeline API fail | Timeline shows error+Retry; other sections usable | E2E | P1 |
| TC-19 | 8 | Retry succeeds | Click Retry after recovery | Section loads, others unaffected | E2E | P1 |
| TC-20 | 8 | Slow section | Delay actions API 5 s | Page interactive; actions shows skeleton | E2E | P2 |
| TC-21 | 9 | Change visible ≤ 15 s | Session B changes status | Session A shows it within 15 s without reload | E2E | P1 |
| TC-22 | 9 | Conditional polling | No change for 5 polls | Responses are 304; no re-render | Integration | P2 |
| TC-23 | 9 | Pause when hidden / resume | Hide tab 60 s, show | No polls while hidden; immediate refresh on show | Unit/E2E | P2 |
| TC-24 | 10 | Draft preserved | Type in a note box; remote change arrives | Text and caret intact | E2E | P1 |
| TC-25 | 10 | Scroll/focus stability | Scroll mid-timeline; new entry arrives | No jump; "1 new entry" button; focus unchanged | E2E | P1 |
| TC-26 | 10 | Dashboard reorder under focus | Focus a row; severity changes | Order not changed under user; "Apply new order" offered | E2E | P2 |
| TC-27 | 10 | Offline indicator and recovery | Go offline then online | "Offline — last updated hh:mm" then clears, backoff capped 60 s | E2E | P1 |
| TC-28 | 10,13 | Announcements | Status change arrives; screen reader on | One polite announcement, no assertive | Manual | P2 |
| TC-29 | 11 | Unauthenticated | Call each read endpoint without session | 401 | Integration | P1 |
| TC-30 | 11 | Roles can read | Admin/Responder/Stakeholder | 200 on dashboard, list, detail | Integration | P1 |
| TC-31 | 11 | Stakeholder sees status updates only | Open detail as Stakeholder | Updates visible; internal timeline entries and change history not shown or served (403) | E2E | P2 |
| TC-32 | 12 | Load | 200 users, 50 active, polling on | Page load p95 ≤ 2 s; no degradation | Load | P1 |
| TC-33 | 12 | Index use | EXPLAIN dashboard and list queries | Index scans, no seq scan on large table | Integration | P2 |
| TC-34 | 13 | Automated a11y | axe on all three views and states | No AA violations | Auto | P1 |
| TC-35 | 13 | Keyboard-only and screen reader | Operate filters, table sort, tabs, retry | All operable, logical focus order, labelled controls, `aria-sort` | Manual | P1 |
| TC-36 | 13 | Non-colour cues | Greyscale / colour-blind simulation | Severity/status distinguishable by text+icon | Manual | P1 |
| TC-37 | 13 | Responsive | 375/768/1280 px, touch | No horizontal scroll, targets ≥ 44 px, cards/tabs on mobile | Manual/E2E | P1 |
| TC-38 | 13 | Zoom and reduced motion | 200% zoom; reduced-motion on | No loss of content; no animation | Manual | P2 |
| TC-39 | 14 | Timezone display | Browser TZ IST | Local time shown, UTC on hover/focus; ages update | E2E | P2 |
| TC-40 | 15 | Empty/no-results/error/stale states | No incidents; filter yields none; API 500; offline | Defined message and next action ("Clear filters", Retry, Declare only for Responder/Admin) | E2E | P1 |
| TC-41 | 16 | Commanded by me | Click quick filter | Only incidents with IC = me; chip removable | E2E | P3 |

## Traceability matrix
| REQ | Test cases | Tasks |
|---|---|---|
| REQ-1 | TC-1,2,3 | T-7, T-8, T-9 |
| REQ-2 | TC-4 | T-8, T-9 |
| REQ-3 | TC-5,6,7 | T-11, T-15 |
| REQ-4 | TC-8,9,10,11 | T-12 |
| REQ-5 | TC-12,13 | T-11, T-14, T-16 |
| REQ-6 | TC-14,15 | T-13 |
| REQ-7 | TC-16,17 | T-19, T-20, T-21 |
| REQ-8 | TC-18,19,20 | T-21, T-22, T-34 |
| REQ-9 | TC-21,22,23 | T-5, T-24, T-25, T-26 |
| REQ-10 | TC-24,25,26,27,28 | T-3, T-27, T-28 |
| REQ-11 | TC-15,29,30,31 | T-8, T-13, T-23, T-30 |
| REQ-12 | TC-32,33 | T-6, T-7, T-31, T-34 |
| REQ-13 | TC-28,34,35,36,37,38 | T-1, T-9, T-14, T-32, T-33 |
| REQ-14 | TC-39 | T-2, T-28, T-29 |
| REQ-15 | TC-40 | T-4, T-10, T-18, T-21 |
| REQ-16 | TC-41 | T-17 |

## Exit criteria
100% of P1 cases pass; ≥ 90% of P2 pass with the rest waived in writing; P3 optional; automated a11y clean and manual keyboard/screen-reader pass signed off; load target (TC-32) met on staging; no open Sev1/Sev2 defects; ≥ 85% coverage on query-building, filter parsing and refresh controller code.
