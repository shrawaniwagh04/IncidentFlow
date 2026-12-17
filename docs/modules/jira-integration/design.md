---
module: jira-integration
doc: design
status: draft
updated: 2026-12-17
---

# Jira Integration — Design

## Overview and boundary
**Owns:** Jira connection config, mapping config, Jira API client, push job, status poller, link between action item and Jira issue (the *key/url fields themselves live on the action item* via its interface), config audit.
**Consumes:** action items (`action-item` interface), identity/role (`access-control`), incident ID (`incident-lifecycle`), job execution/retry (`integration-resilience`).
**Does not own:** action item statuses/model, retry policy, "sync failed" UI, timeline.
Stack-neutral: REST/JSON, relational DB, a job runner (shared with `integration-resilience`).

## Architecture
```mermaid
flowchart LR
  UI[Web UI] --> API[Jira REST API]
  API --> AUTHZ[AuthZ guard]
  API --> CFG[(jira_config / mappings)]
  API -->|enqueue| Q[(Job queue)]
  Q --> PUSH[Push worker]
  POLL[Poll scheduler 60s] --> Q
  Q --> SYNC[Sync worker]
  PUSH --> CL[Jira client]
  SYNC --> CL
  CL -->|HTTPS 10s timeout| JIRA[(Jira Cloud)]
  PUSH --> AI[action-item interface]
  SYNC --> AI
  CL --> SEC[Secret store]
```
- **Jira client:** the only component that holds the token (read from secret store at call time); adds timeout, `Retry-After` handling, request-ID logging with token redaction.
- **Push worker:** builds issue payload from the mapping, creates the issue, then calls `recordSyncResult`.
- **Sync worker:** batches linked non-terminal items, queries Jira, maps statuses, calls `applyExternalStatus`.
- Jobs are run/retried via the `integration-resilience` runner; this module supplies handlers and reports success/failure.

## Data model
**jira_config** (single row): `site_url` (https, `*.atlassian.net`), `account_email`, `secret_ref` (pointer to secret store; token never in DB plaintext), `project_key`, `issue_type_id`, `enabled`, `updated_by`, `updated_at`, `last_poll_at`, `last_poll_ok`.
**jira_field_mapping**: `app_field`, `jira_field_id`, `transform` (e.g. priority table, text→ADF), plus `fixed_fields` JSON for required custom fields.
**jira_priority_map**: `app_priority` → `jira_priority_id`.
**jira_status_map**: `match_type` (status | resolution), `jira_value`, `app_status`, `reason_template` (for Won't do). Fallback: Jira status category.
**jira_config_audit** (append-only): `id`, `actor_id`, `at`, `action` (config | mapping | token_rotated | enabled | disabled), `before`, `after` (secrets excluded).
**jira_push** (one row per action item): `action_item_id` (unique), `idempotency_label` (`incidentflow-ai-<id>`), `state` (pending | created | failed), `issue_key`, `created_at`. Prevents duplicates (REQ-8).
On the action item (owned by `action-item`): `jira_issue_key`, `jira_issue_url`, `jira_last_status`, `jira_sync_state`.

## API / interfaces
Errors: 400, 401, 403, 404, 409 (already pushed), 422 (not configured / invalid mapping), 502 only for admin test/lookup calls (not for push).

| Method & path | Roles | Request | Response |
|---|---|---|---|
| `GET /integrations/jira` | Admin | – | config, `tokenSet: bool`, no secret |
| `PUT /integrations/jira` | Admin | `{siteUrl, email, token?, enabled}` (token optional on update) | 200 |
| `POST /integrations/jira/test` | Admin | – | `{ok, reason?}` |
| `GET /integrations/jira/projects`, `/projects/{key}/issue-types`, `/priorities`, `/fields` | Admin | – | lists from Jira |
| `PUT /integrations/jira/project` | Admin | `{projectKey, issueTypeId}` | 200 |
| `PUT /integrations/jira/mapping` | Admin | fields, priorities, statuses, fixedFields | 200; 422 if invalid |
| `GET /integrations/jira/status` | any authed | – | `{enabled, configured, lastPollAt}` (drives disabled state) |
| `POST /action-items/{id}/jira` | Responder, IC, Admin | – | 202 `{pushId}`; 409 if linked; 422 if not enabled |
| `GET /integrations/jira/audit` | Admin | – | audit list |

Internal contracts used: `action-item.getItemForSync`, `recordSyncResult`, `applyExternalStatus(id, status, reason, source="jira-sync")`, `listLinked`. Registered with `integration-resilience` as an adapter (`subscribes`, `buildDeliveries`, `deliver`); push and sync are deliveries whose `deliver` returns `ok | retryable | permanent` (success | retryable | permanent in the resilience contract).

## Key flows
**Push:** API validates role + enabled + not already linked → inserts `jira_push(pending)` → enqueue → 202. Worker: look up existing issue by label (idempotency) → if found, link it; else create issue (summary, ADF description incl. INC-n link, priority, due date, assignee via `user/search?query=email`, labels) → `recordSyncResult` → `jira_push.created`. Failures: 5xx/timeout/429 → `retryable`; 400 field/permission error → `permanent` with message; assignee not found → create unassigned (REQ-12). The failure is surfaced by `integration-resilience`.
**Sync:** scheduler every 60 s selects linked non-terminal items → one JQL `key in (…)` per ≤ 100 keys (paged) → for each changed `status`/`resolution`, map via `jira_status_map`, else status category → `applyExternalStatus` → store `jira_last_status`. Won't-do mapping sets reason template. Poll failure → `retryable`, next tick continues; `last_poll_ok` updated.
**Config change:** PUT → validate (https + atlassian.net host, mapping references exist in Jira on save) → store secret in secret store → audit row.

## Events
Produced: `jira.issue_created`, `jira.status_synced` (feed timeline via `action-item`'s own change events, since the status change goes through `applyExternalStatus`), `jira.push_failed`/`jira.sync_failed` reported to `integration-resilience`. Consumed: none (push is user-initiated).

## Security and permissions
| Action | Admin | IC | Responder | Stakeholder |
|---|---|---|---|---|
| Configure/test/map | ✔ | ✘ | ✘ | ✘ |
| Push action item | ✔ | ✔ | ✔ | ✘ |
| View key/link/status | ✔ | ✔ | ✔ | ✔ |
Guard on every route (NFR-5). Token: secret store/env only, read at call time, redacted in logs and error messages, never returned, rotation recorded. Outbound calls allow-listed to the configured `*.atlassian.net` host (SSRF). User-supplied text is escaped into ADF, never interpreted as markup/JQL (JQL built from validated keys only).

## Error handling and observability
Errors mapped to stable codes (`JIRA_AUTH`, `JIRA_PERMISSION`, `JIRA_FIELD`, `JIRA_RATE_LIMIT`, `JIRA_TIMEOUT`, `JIRA_UNAVAILABLE`). Logs: action item id, issue key, endpoint, status code, latency, no headers/body secrets. Metrics: push success/fail, sync lag (now − oldest unsynced change), last successful poll age, 429 count; alert if poll age > 10 min.

## Alternatives and decisions
- **ADR-1 Polling vs webhooks:** Jira Cloud webhooks need a publicly reachable endpoint, registration permissions, and refresh handling; NFR-1 wants the tool to work without extra inbound exposure. Chose polling (60 s), keep webhook as later optimisation (Q-2).
- **ADR-2 API token vs OAuth 3LO:** token with a service account is simplest for single-tenant v1; actions are attributed in Jira to the service account. OAuth deferred (Q-1).
- **ADR-3 Idempotency by label + `jira_push` row:** Jira has no idempotency keys; label lookup before create avoids duplicates on retry.
- **ADR-4 Status sync via action-item interface:** keeps audit/timeline rules (FR-32) in one place.
- **ADR-5 Link fields on the action item:** per FR-37; this module never writes action-item tables directly.

## Requirement mapping
| REQ | Design element |
|---|---|
| REQ-1 | `PUT/GET /integrations/jira`, secret store, `secret_ref` |
| REQ-2 | `POST /integrations/jira/test` |
| REQ-3 | project/issue-type lookup + `PUT /project` |
| REQ-4 | `jira_field_mapping`, `jira_priority_map`, `PUT /mapping` |
| REQ-5 | `jira_status_map`, category fallback |
| REQ-6 | `POST /action-items/{id}/jira`, queue, push worker |
| REQ-7 | push flow, ADF body with incident link, `recordSyncResult` |
| REQ-8 | `jira_push` unique row, label lookup, 409 |
| REQ-9 | poll scheduler + sync worker (60 s, batched JQL) |
| REQ-10 | `applyExternalStatus(source="jira-sync")` |
| REQ-11 | status map `reason_template` for resolution |
| REQ-12 | assignee lookup fallback |
| REQ-13 | async workers, 10 s timeout, handler contract to `integration-resilience` |
| REQ-14 | AuthZ guard + permission matrix |
| REQ-15 | `jira_config_audit` |
| REQ-16 | `GET /integrations/jira/status` |
| REQ-17 | Jira client `Retry-After`, batched JQL |
| REQ-18 | logging/metrics section |
