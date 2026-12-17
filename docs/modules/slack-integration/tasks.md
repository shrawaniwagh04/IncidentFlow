---
module: slack-integration
doc: tasks
status: draft
updated: 2026-12-17
---

# Slack Integration — Tasks

Format: `T-n title (REQs) [size] [depends]`. Paths indicative until the stack is chosen.

## P0 Foundations
- [ ] T-1 Create Slack app manifest (scopes, `/incident` command, interactivity URL) and install to test workspace (REQ-1, REQ-6) [S]
- [ ] T-2 Slack Web API client wrapper: 10 s timeout, token from secret store, redacted logging (REQ-10, REQ-13) [M]
- [ ] T-3 Error classifier: retryable vs permanent incl. 429 Retry-After (REQ-14) [S] [depends: T-2]
- [ ] T-4 Fake Slack server for CI tests (all) [M] [depends: T-2]
- [ ] T-5 Handler result contract + local runner stub matching `integration-resilience` (REQ-10) [S]

## P1 Admin config
- [ ] T-6 Migration: `slack_config`, `slack_config_audit` (REQ-1) [S]
- [ ] T-7 API `GET/PUT /integrations/slack`, secrets write-only, validation of channel and token (REQ-1, REQ-13) [M] [depends: T-2, T-6]
- [ ] T-8 API `POST /integrations/slack/test` with missing-scope detection (REQ-15) [S] [depends: T-7]
- [ ] T-9 UI: admin Slack page with status chip, replace-secret, toggle, test, states (REQ-1, REQ-15) [M] [depends: T-8]

## P2 Outbound
- [ ] T-10 Migration: `slack_user_link`, `slack_incident_channel`, `slack_message_log` (REQ-3, REQ-12) [S] [depends: T-6]
- [ ] T-11 User mapper: email lookup, cache, refresh, deactivated check (REQ-3, REQ-9) [M] [depends: T-10]
- [ ] T-12 Event dispatcher subscribing to lifecycle/timeline/roles events, one job per event+handler (REQ-10, REQ-12) [M] [depends: T-5]
- [ ] T-13 Handler `CreateChannel`: name rules, collision suffix, invites, summary + pin, link store (REQ-2, REQ-12) [L] [depends: T-11, T-12]
- [ ] T-14 Message builder: concise text, text+emoji severity, link, escaped mentions (REQ-4, REQ-5) [S]
- [ ] T-15 Handlers `AnnounceChange` and `AnnounceStatusUpdate` to announce + incident channel, idempotent (REQ-4, REQ-5, REQ-12) [M] [depends: T-12, T-14]
- [ ] T-16 Handler `InviteResponder` for late additions (REQ-2) [S] [depends: T-13]
- [ ] T-17 Emit `integration.slack.*` result events for timeline/resilience (REQ-10) [S] [depends: T-13]

## P3 Inbound
- [ ] T-18 Signature + timestamp verification middleware on raw body (REQ-8) [S] [depends: T-2]
- [ ] T-19 `/slack/commands` router with ≤ 3 s ack and `response_url` follow-ups (REQ-11) [M] [depends: T-18]
- [ ] T-20 Declare flow: modal (incl. IC picker, IC ≠ declarer), submit handler, `actAs` call to lifecycle, result post (REQ-6, REQ-9) [L] [depends: T-11, T-19, access-control T-29, incident-lifecycle T-11]
- [ ] T-21 Note flow: `/incident note` calling `POST ./timeline/notes` via `actAs`, ID inference from channel, message shortcut (REQ-7, REQ-9) [M] [depends: T-19, access-control T-29, incident-timeline note API]
- [ ] T-22 Ephemeral error catalogue (unmapped, forbidden, unknown ID, Slack down) (REQ-9) [S] [depends: T-19]

## P4 Hardening
- [ ] T-23 Wire handlers to `integration-resilience` (retry, "sync failed", manual retry) and run outage drill (REQ-10) [M] [depends: T-17]
- [ ] T-24 Metrics and structured logs, config-status flip to failing on permanent auth errors (REQ-16, REQ-14) [S] [depends: T-15]
- [ ] T-25 Secret-leak test: scan logs/responses for token patterns (REQ-13) [S] [depends: T-7]
- [ ] T-26 Accessibility pass of admin page; text fallback on messages (REQ-1, REQ-4) [S] [depends: T-9, T-14]
- [ ] T-27 Setup guide: app install, scopes, env/secret names, troubleshooting, mapping rules (all) [S] [depends: T-23]
