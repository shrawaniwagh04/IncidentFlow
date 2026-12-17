---
module: slack-integration
doc: design
status: draft
updated: 2026-12-17
---

# Slack Integration — Design

## Overview and boundary
**Owns:** Slack configuration, Slack↔user mapping cache, incident↔channel link, outbound message/channel handlers, inbound command/interaction endpoints, Slack error classification.
**Consumes:** lifecycle, timeline, roles events; lifecycle and timeline write APIs; user directory.
**Delegates:** retry, backoff, "sync failed" state, manual retry and timeline logging of failures to `integration-resilience`. This module supplies handlers and a retryable/permanent verdict only.
Stack undecided; assumes REST/JSON, relational DB, the lifecycle outbox/worker pattern.

## Architecture
```mermaid
flowchart LR
  OB[Lifecycle/Timeline/Roles outbox events] --> DISP[Event dispatcher]
  DISP --> JOBS[Integration job runner - integration-resilience]
  JOBS --> H[Slack handlers]
  H --> SC[Slack Web API client]
  SC --> SLACK[(Slack)]
  SLACK -->|slash cmd / interactions| IN[Inbound endpoints]
  IN --> SIG[Signature + replay check]
  SIG --> MAP[User mapper]
  MAP --> CORE[Lifecycle / Timeline APIs]
  CFG[(slack_config)] --> H
  SECRETS[(Secret store)] --> SC
  SECRETS --> SIG
```
- **Event dispatcher:** maps events to jobs; one job per (event id, handler).
- **Handlers:** `CreateChannel`, `AnnounceChange`, `AnnounceStatusUpdate`, `InviteResponder`. Each is idempotent and returns `ok | retryable(after?) | permanent(reason)`.
- **Slack client:** thin wrapper, 10 s timeout, reads token from secret store per call; never logs headers or bodies with tokens.
- **Inbound endpoints:** verify, map user, acknowledge in ≤ 3 s, continue work asynchronously via `response_url`.

## Data model
**slack_config** (single row): `workspace_id`, `announce_channel_id`, `create_channel_enabled` (bool), `bot_token_ref`, `signing_secret_ref` (references into secret store, never the secrets), `status` (not_configured | connected | failing), `last_checked_at`, `updated_by`, `updated_at`.
**slack_user_link**: `user_id` (FK), `slack_user_id`, `matched_by` (email), `verified_at`; unique on both ids.
**slack_incident_channel**: `incident_id` (unique), `channel_id`, `channel_name`, `created_at`.
**slack_message_log**: `event_id`, `handler`, `channel_id`, `slack_ts`, `created_at`; unique `(event_id, handler, channel_id)` — idempotency key (REQ-12).
**slack_config_audit**: actor, at, before/after (secret refs only).

## API / interfaces
Admin (role Admin, session auth):
| Method & path | Request | Response |
|---|---|---|
| `GET /integrations/slack` | – | config with secret fields as `configured: true/false`, status, missing scopes |
| `PUT /integrations/slack` | `{announceChannelId, createChannelEnabled, botToken?, signingSecret?}` (secrets write-only) | 200; 400 invalid channel; 422 token fails auth check |
| `POST /integrations/slack/test` | – | `{ok, scopesMissing[], detail}` |

Inbound (Slack-signed, no session):
| Path | Purpose |
|---|---|
| `POST /slack/commands` | `/incident declare`, `/incident note`, `/incident help` |
| `POST /slack/interactions` | modal submit, message shortcut "Add to timeline" |

Errors inbound: 401 bad signature/timestamp; otherwise always 200 with an ephemeral message (Slack requirement), carrying the reason.
Internal contract: the handlers are exposed to `integration-resilience` as an adapter (`subscribes`, `buildDeliveries`, `deliver`); each handler outcome maps to its `DeliveryResult` (`ok` = success, `retryable{retryAfter?}`, `permanent{code}`). Reconciled with `integration-resilience/design.md`.

## Key flows
**Declare → channel:** `incident.declared` → job `CreateChannel` → if disabled, skip; if link exists, return ok (idempotent) → `conversations.create` (name collision → suffix) → resolve IC/responders to Slack ids via mapping → `conversations.invite` → post summary + pin → store link → job `AnnounceChange` to announce channel. Failure paths: 429 → retryable(retry-after); `invalid_auth`/`missing_scope` → permanent + status=failing; `name_taken` → retry with suffix; partial invite failure → ok with "not invited" noted.
**Change/status update:** event → `AnnounceChange`/`AnnounceStatusUpdate` → post to announce channel and incident channel (if any); unique message log prevents duplicates; ordering per incident preserved by the dispatcher.
**Slash declare:** receive → verify signature → map `slack_user_id` → user (deny if unmapped/deactivated) → role pre-check for friendly message → `views.open` within 3 s → on submit validate that the picked IC maps to an active app user different from the declarer (inline modal error otherwise), then call `POST /incidents` (with `commanderId`) as the user via `access-control` `actAs(slackPrincipalId, userId)` (REQ-18 there; the lifecycle guard enforces the user's role and audits `via: slack-integration`) → post result via `response_url`.
**Note:** parse ID (from text or channel link) → `POST /incidents/{publicId}/timeline/notes` with `{body}` (no `occurredAt`; see `incident-timeline/design.md`) as the user via `actAs` → ephemeral confirmation. Unknown ID → ephemeral error.
**Mapping:** on first use or on `users:read.email` lookup by the user's email; cached; refreshed when a lookup fails; deactivated Incident Flow users lose access immediately (status checked per request).

## Events
Consumes: `incident.*` (lifecycle), `incident.status_update_posted` (timeline; payload `{eventId, incidentId, publicId, updateId, actorId, at, status, message}`), responder added (roles). Produces for `integration-resilience`/timeline: `integration.slack.succeeded|failed` with `incidentId, handler, outcome, error code` (FR-22 "integration events").

## Security and permissions
- Signature: HMAC-SHA256 of `v0:timestamp:body`, constant-time compare, 5-minute window, raw body used (REQ-8).
- Inbound acts only as the mapped user; no elevated service role; target module enforces authz (REQ-9, NFR-5).
- Secrets: from secret store/env, loaded at call time, write-only in the admin API, redacted in logs and error bodies (REQ-13).
- Bot scopes minimal: `channels:manage`, `channels:read`, `chat:write`, `commands`, `users:read`, `users:read.email`, `pins:write`.
- Input from Slack is length-limited and treated as untrusted text; messages escape mentions (`<!channel>`, `<!here>`) from user content to prevent unwanted pings.
- Admin routes Admin-only; config changes audited.

## Error handling and observability
Classification table (REQ-14): 429 / 5xx / network timeout → retryable; `invalid_auth`, `token_revoked`, `missing_scope`, `channel_not_found`, `is_archived` → permanent; `name_taken` → handled in handler. Metrics: calls by handler and outcome, latency, 429 count, inbound reject count, config status. Structured logs carry `eventId`, `incidentId`, never secrets.

## Alternatives and decisions
- **ADR-1 Email matching vs manual linking:** chose email match for zero admin work; manual link UI deferred (A-2).
- **ADR-2 Events vs direct calls from lifecycle:** consume outbox events so Slack cannot affect core writes (NFR-9).
- **ADR-3 Retry in this module vs shared:** use `integration-resilience` to avoid duplicating retry/UI (FR-40).
- **ADR-4 Slack Events API (chat → timeline):** not needed for v1.
- **ADR-5 Service call on behalf of user vs impersonation token:** `actAs` (defined by `access-control` REQ-18, a registered Slack service principal) with authz still in the target module; keeps one enforcement point. Resolved: no elevated service role.

## Requirement mapping
| REQ | Design element |
|---|---|
| REQ-1 | slack_config, `/integrations/slack`, secret refs |
| REQ-2 | `CreateChannel` handler, slack_incident_channel |
| REQ-3 | slack_user_link, mapper |
| REQ-4 | `AnnounceChange` handler |
| REQ-5 | `AnnounceStatusUpdate` handler |
| REQ-6 | `/slack/commands` declare flow, modal |
| REQ-7 | note flow, message shortcut |
| REQ-8 | signature + replay check |
| REQ-9 | user mapper, on-behalf-of calls, ephemeral denials |
| REQ-10 | job runner via `integration-resilience`, timeouts |
| REQ-11 | ack-then-async inbound pattern |
| REQ-12 | slack_message_log unique key, link check |
| REQ-13 | secret store refs, log redaction |
| REQ-14 | classification table, Retry-After handling |
| REQ-15 | `POST /integrations/slack/test`, status |
| REQ-16 | metrics and structured logs |
