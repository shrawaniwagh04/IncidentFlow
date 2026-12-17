---
module: slack-integration
doc: spec
status: draft
updated: 2026-12-17
---

# Slack Integration — Spec

## Purpose
Brings incident coordination into Slack: creates a dedicated channel per incident, announces declarations and changes, mirrors stakeholder status updates, and lets people declare an incident or add a timeline note from Slack. It is a consumer and a thin client of other modules; it owns no incident data.

## Problem / goal
Responders already live in Slack. Goal: the right people are in one channel within seconds of declaration, updates reach Slack without retyping, and Slack problems never block an incident action.

## Users / personas
- **Admin** – configures the connection, default channel and options.
- **IC / Responder** – get channel + notifications; declare and add notes from Slack.
- **Stakeholder** – receives updates in the announcement channel; cannot declare from Slack.

## Scope
**In scope:** Admin Slack config, channel creation and invites, outbound notifications (declare, severity, status, stakeholder status updates), slash command/action for declare and note, Slack↔user mapping, request signature verification, secret handling, error classification for the retry module.

**Out of scope:** retry scheduling, "sync failed" UI and manual retry, timeline logging of failures (`integration-resilience`); incident rules (`incident-lifecycle`); timeline/notes storage (`incident-timeline`); responder list (`incident-roles`); Microsoft Teams; inbound monitoring/alert ingestion; channel archiving (see Q-3); two-way sync of Slack chat into the timeline.

## Requirements
| ID | Requirement | Priority | Source |
|---|---|---|---|
| REQ-1 | Admin can configure Slack: bot token and signing secret (read from secret store/env, write-only in UI, never shown back), default announcement channel, and a toggle "create channel on declaration". | Must | FR-33, FR-34, NFR-6 |
| REQ-2 | When enabled, on `incident.declared` create a dedicated channel named `inc-<n>-<slug>` and invite the IC and current responders who have a mapped Slack account; post a pinned summary with the incident link. | Must | FR-33 |
| REQ-3 | Maintain a Slack↔Incident Flow user mapping by matching verified email; users with no match are skipped for invites and reported in the channel post. | Must | FR-33, FR-36 |
| REQ-4 | Post to the configured announcement channel on declaration, severity change, status change and resolve/reopen, showing ID, title, severity, status, actor, reason and a link. When a dedicated channel exists, also post there. | Must | FR-34 |
| REQ-5 | Post each stakeholder status update (message + status) to the announcement channel and the incident channel. | Must | FR-35 |
| REQ-6 | Slash command `/incident declare` opens a modal (title, description, severity, services, Incident Commander) and creates the incident through the lifecycle API as the mapped user. | Must | FR-36 |
| REQ-7 | `/incident note INC-n <text>` (and a message shortcut "Add to timeline") posts a manual timeline note through the timeline API as the mapped user. Within an incident channel the ID is inferred. | Must | FR-36 |
| REQ-8 | Every inbound request is verified with the Slack signing secret and rejected if the timestamp is older than 5 minutes or the signature is invalid (401, nothing executed). | Must | NFR-7 |
| REQ-9 | Inbound actions run with the mapped user's identity and role, enforced by the target module (Stakeholder cannot declare; non-IC rules unchanged). Unmapped or deactivated users get an ephemeral denial. All resulting writes are attributed to that user. | Must | FR-4, NFR-5 |
| REQ-10 | Outbound calls are asynchronous, time-boxed (≤ 10 s), and run as retryable jobs owned by `integration-resilience`; Slack failure never fails or delays a core action. | Must | FR-40, NFR-9 |
| REQ-11 | Slash commands and interactions acknowledge within 3 s; heavy work continues asynchronously with a follow-up ephemeral message. | Must | Slack platform limit |
| REQ-12 | Handlers are idempotent per event id: redelivery never creates a second channel or duplicate messages. | Must | NFR-9 |
| REQ-13 | Tokens, signing secrets and Slack payload secrets never appear in logs, API responses, or the UI. | Must | NFR-6 |
| REQ-14 | On Slack 429 the handler honours `Retry-After` and reports a retryable failure; other 4xx/5xx and Slack error codes are classified retryable vs permanent (e.g. `invalid_auth`, `channel_not_found` permanent). | Should | NFR-9 |
| REQ-15 | Admin can run "Test connection" (auth check + post test message) and sees connection status and missing scopes. | Should | FR-34 (config) |
| REQ-16 | Structured logs and metrics per outbound/inbound call (type, incident, outcome, latency). | Should | NFR-11 |

## Scenarios and acceptance criteria
**S1 Declare with channel (REQ-2, 4, 12)** Given channel creation is on and the IC and 2 responders are mapped, when an incident is declared, then `#inc-12-payments-outage` exists with all three invited, the summary is posted, and the announcement channel gets a post. A redelivered event creates nothing new.
**S2 Unmapped responder (REQ-3)** Given one responder has no Slack match, when the channel is created, then they are skipped and the summary lists "not invited: <name>".
**S3 Status change (REQ-4)** Given the IC moves status to Mitigating with a reason, then both channels receive one message with actor, old→new and reason.
**S4 Stakeholder update (REQ-5)** Given a Responder posts a status update, then it appears in Slack with the status label.
**S5 Declare from Slack (REQ-6, 9, 11)** Given a mapped Responder runs `/incident declare`, then a modal opens within 3 s; on submit with a different mapped user as IC the incident is created as them and a link is posted back; choosing themselves as IC shows an inline modal error. For a mapped Stakeholder the reply is "You don't have permission to declare incidents".
**S6 Note from Slack (REQ-7)** Given `/incident note INC-12 db failover started` in the incident channel, then a timeline note by that user appears; an unknown ID returns an ephemeral error.
**S7 Forged request (REQ-8)** Given a request with a bad signature or old timestamp, then 401 and no side effects.
**S8 Slack outage (REQ-10, 14)** Given Slack returns 500, when the IC changes status, then the change succeeds and the failure is handed to `integration-resilience` as retryable.
**S9 Secrets (REQ-1, 13)** Given an Admin reopens the config page, then token fields show "configured" only; logs contain no token.

## Non-functional requirements
- **Performance:** inbound ack ≤ 3 s; no Slack call in any core request path (NFR-2).
- **Security:** signature verification, least-privilege bot scopes (create/manage channels, invite, post, users:read.email, commands); secrets from secret store; TLS.
- **Accessibility:** admin config page WCAG 2.1 AA; Slack messages carry text fallback, not colour-only severity.
- **Audit:** config changes recorded with actor and time; outbound results surface as integration events through `integration-resilience`.
- **Time:** timestamps UTC internally; Slack messages use Slack date formatting so each reader sees local time (NFR-10).

## UI / UX notes
- Admin page: status chip (Connected / Failing / Not configured) with text, "Test connection", secret fields as write-only with "Replace" action, toggle with helper text, channel picker validation, missing-scope list, empty/loading/error states.
- Slack messages: first line "INC-12 · SEV2 · Mitigating — title", short, scannable; severity as text + emoji, not emoji alone; link button to the incident.
- Ephemeral error text is plain and actionable ("Link your account: your Slack email must match your Incident Flow email").
- Modal uses clear labels, severity options with descriptions, at most 5 fields (the IC is a user picker; it must resolve to an active app user other than the declarer).

## Dependencies
- `incident-lifecycle` – events (`incident.declared`, `severity_changed`, `status_changed`, `resolved`, `reopened`) and `POST /incidents`; `isCommander`.
- `incident-timeline` – status update event and note creation API (contract to be defined there).
- `incident-roles` – current responders list and responder-added event (for late invites).
- `access-control` – user directory and emails for mapping; role resolution; `actAs` service-principal mechanism (REQ-18) for inbound commands.
- `incident-timeline` – `POST /incidents/{publicId}/timeline/notes` for `/incident note`; event `incident.status_update_posted` for announcements.
- `integration-resilience` – retry/backoff, "sync failed" state, manual retry, timeline logging of failures.

## Assumptions / Open questions
- A-1: One Slack workspace, one bot app, installed by an Admin (discovery A1).
- A-2: Mapping is by verified email only; no manual link UI in v1.
- A-3: The default announcement channel is a public channel the bot is a member of; incident channels are public.
- A-4: Late-added responders are invited when `incident-roles` emits an event.
- Q-1: Private vs public incident channels? (Assumed public.)
- Q-2: Channel name collisions or Slack length limit (80): suffix with `-2` and truncate slug. Confirm.
- Q-3: Archive the channel on resolve? (Assumed no; left open for stakeholders to read.)
- Q-4: Should Slack-initiated declare require the user to pick services in the modal, or is a default service allowed? (Assumed required, as in lifecycle A-2.)
- Q-6: Is one post per change in two channels acceptable, or should the announcement channel get only declare/resolve? (Assumed all changes.)
- Q-5: Enterprise Grid / multiple workspaces are out of scope; confirm.
