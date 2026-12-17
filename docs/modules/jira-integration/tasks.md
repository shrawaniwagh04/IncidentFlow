---
module: jira-integration
doc: tasks
status: draft
updated: 2026-12-17
---

# Jira Integration — Tasks

Format: `T-n title (REQs) [size] [depends]`. Paths indicative until the stack is chosen.

## P0 Contracts
- [ ] T-1 Document and stub `action-item` interface (`getItemForSync`, `recordSyncResult`, `applyExternalStatus`, `listLinked`) (REQ-6, 7, 10) [S] — done when stub passes contract tests
- [ ] T-2 Document handler contract with `integration-resilience` (`ok/retryable/permanent`) and stub runner (REQ-13) [S]
- [ ] T-3 Obtain Jira Cloud sandbox project and service-account token; add recorded-fixture fake Jira for tests (REQ-1, 9) [M]

## P1 Config
- [ ] T-4 Migration: `jira_config`, `jira_config_audit` (REQ-1, 15) [S]
- [ ] T-5 Secret-store adapter: write/read-by-ref, no plaintext in DB (REQ-1) [M] [depends: T-4]
- [ ] T-6 Jira client: auth, 10 s timeout, `Retry-After`, error-code mapping, token redaction (REQ-13, 17, 18) [M] [depends: T-5]
- [ ] T-7 API: `GET/PUT /integrations/jira` with write-only token, URL validation (https, `*.atlassian.net`) (REQ-1, 14) [M] [depends: T-5]
- [ ] T-8 API: `POST /integrations/jira/test` with reason mapping (REQ-2) [S] [depends: T-6, T-7]
- [ ] T-9 API: projects, issue types, priorities, fields lookups + `PUT /project` (REQ-3) [M] [depends: T-6]
- [ ] T-10 Audit writes for config changes incl. token_rotated (REQ-15) [S] [depends: T-7]
- [ ] T-11 UI: admin connection and project screen (token field masked, "set" state, test button, error states) (REQ-1, 2, 3) [M] [depends: T-8, T-9]

## P2 Mapping
- [ ] T-12 Migration: field, priority, status mapping tables with defaults (REQ-4, 5) [S] [depends: T-4]
- [ ] T-13 API: `PUT /integrations/jira/mapping` with validation against Jira (create-meta, fixed fields) (REQ-4, 5, 11) [M] [depends: T-9, T-12]
- [ ] T-14 UI: mapping editor (priority, fields, statuses, Won't do reason) (REQ-4, 5, 11) [M] [depends: T-13]

## P3 Push
- [ ] T-15 Migration: `jira_push` with unique `action_item_id` (REQ-8) [S] [depends: T-4]
- [ ] T-16 Issue payload builder (ADF, incident link, priority, due date, labels) (REQ-7) [M] [depends: T-13]
- [ ] T-17 Assignee lookup by email with unassigned fallback (REQ-12) [S] [depends: T-6]
- [ ] T-18 Push endpoint `POST /action-items/{id}/jira` (authz, enabled, 409/422, 202) (REQ-6, 8, 14, 16) [M] [depends: T-1, T-15]
- [ ] T-19 Push worker with label-based idempotency and `recordSyncResult` (REQ-7, 8) [M] [depends: T-16, T-17, T-18, T-2]
- [ ] T-20 `GET /integrations/jira/status` for UI disabled state (REQ-16) [S] [depends: T-7]
- [ ] T-21 UI: push button, pending/linked/disabled states, key link display (REQ-6, 7, 16) [M] [depends: T-19, T-20]

## P4 Sync back
- [ ] T-22 Poll scheduler (60 s) and batched JQL (≤ 100 keys, paging) (REQ-9, 17) [M] [depends: T-6, T-1]
- [ ] T-23 Status mapping engine (status/resolution/category fallback, Won't do reason) (REQ-5, 11) [M] [depends: T-12]
- [ ] T-24 Apply via `applyExternalStatus(source="jira-sync")`, store last status, stop polling on terminal (REQ-9, 10) [M] [depends: T-22, T-23]

## P5 Hardening
- [ ] T-25 Wire handlers to `integration-resilience` runner; verify core actions unaffected during Jira outage (REQ-13) [M] [depends: T-19, T-24]
- [ ] T-26 Metrics and alerts: push/sync outcomes, sync lag, last poll age, 429 (REQ-18) [S] [depends: T-24]
- [ ] T-27 Log-redaction test and security checks (SSRF, injection into JQL/ADF) (REQ-1, 13, 18) [M] [depends: T-19, T-24]
- [ ] T-28 Permission-matrix tests for all routes (REQ-14) [S] [depends: T-18, T-13]
- [ ] T-29 Accessibility pass on admin and push/sync UI (REQ-1, 4, 16) [M] [depends: T-14, T-21]
- [ ] T-30 Sandbox end-to-end run and admin/runbook docs (all) [M] [depends: T-25]
