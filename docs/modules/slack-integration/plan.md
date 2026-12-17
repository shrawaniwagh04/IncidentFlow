---
module: slack-integration
doc: plan
status: draft
updated: 2026-12-17
---

# Slack Integration — Plan

## Approach
Build outbound first (value without inbound risk), then inbound commands. Develop against a Slack test workspace and a fake Slack server for CI. Retry/resilience comes from `integration-resilience`; until it exists, run handlers through a minimal local runner behind the same interface.

## Phases
| Phase | Goal | Exit criteria |
|---|---|---|
| P0 Foundations | Slack app manifest (scopes, commands), test workspace, secret-store access, Slack client wrapper, fake Slack for tests | Client posts a message in test workspace; CI uses fake |
| P1 Admin config | Config API + page, test connection, audit | REQ-1, 13, 15 pass |
| P2 Outbound | Channel creation, invites, user mapping, announcements, status updates, idempotency | REQ-2–5, 12, 14 pass |
| P3 Inbound | Signature check, `/incident declare` and `note`, shortcut, ephemeral errors | REQ-6–9, 11 pass |
| P4 Hardening | Resilience integration, failure drills, metrics, a11y of admin page | REQ-10, 16 pass; Slack-outage drill passes |

## Sequencing and dependencies
- P0 blocks all. P2 needs lifecycle outbox events (lifecycle P4, T-20/T-21) and user directory from `access-control`. P3 needs lifecycle `POST /incidents` (lifecycle P2) and the timeline note API. Responder invites need `incident-roles`; until then invite IC only (A-4).
- `integration-resilience` interface (job result + "sync failed") must be agreed before P4; stub earlier.
- Blocking decisions: Q-1 (public/private), Q-4 (services in modal).

## Risks and mitigations
| Risk | Mitigation |
|---|---|
| Slack rate limits during busy incidents | Honour Retry-After, per-channel ordering, small messages |
| Email mismatch leaves users unmapped | Skip with visible note; manual link UI as follow-up |
| 3 s ack limit missed under load | Ack first, async follow-up; no DB-heavy work before ack |
| Duplicate channels from redelivery | Unique link + message log, handler idempotency tests |
| Token leakage | Secret refs only, redaction tests, scoped bot token |
| Missing Slack admin approval delays start | Request app install in P0 |

## Rollout
Feature flag: Slack integration off until an Admin configures and passes Test connection. Roll out in staging workspace, then production workspace with channel creation disabled first, enabled after one dry run.

## Definition of done
All Must requirements pass tests; traceability complete; failure drill (Slack down) shows core actions unaffected; secrets never in logs (verified); permission and signature tests green; reviews in `review.md` resolved; setup guide written.

## Estimate (rough)
P0 2 d, P1 2 d, P2 4 d, P3 4 d, P4 2 d ≈ 14 dev-days for one engineer.
