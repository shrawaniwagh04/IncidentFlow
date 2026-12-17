# Modules

Each module has its own `spec`, `design`, `plan`, `tasks`, `test` and `review` docs. Modules interact only through the interfaces stated in their design docs.

| Module | Purpose | FRs | Status | Docs |
|---|---|---|---|---|
| access-control | SSO sign-in, global roles, user invite/deactivate/role change, identity for other modules | FR-1–4 | in progress | [spec](access-control/spec.md) · [design](access-control/design.md) · [plan](access-control/plan.md) · [tasks](access-control/tasks.md) · [test](access-control/test.md) · [review](access-control/review.md) |
| incident-lifecycle | Declare incidents; severity, status, services, resolution, audit, events | FR-5–12 | built | [spec](incident-lifecycle/spec.md) · [design](incident-lifecycle/design.md) · [plan](incident-lifecycle/plan.md) · [tasks](incident-lifecycle/tasks.md) · [test](incident-lifecycle/test.md) · [review](incident-lifecycle/review.md) |
| incident-roles | Per-incident IC, handoff, responders and role labels | FR-13–16 | built | [spec](incident-roles/spec.md) · [design](incident-roles/design.md) · [plan](incident-roles/plan.md) · [tasks](incident-roles/tasks.md) · [test](incident-roles/test.md) · [review](incident-roles/review.md) |
| incident-visibility | Dashboard, list/search/filter, incident detail page, live updates | FR-17–20 | in progress | [spec](incident-visibility/spec.md) · [design](incident-visibility/design.md) · [plan](incident-visibility/plan.md) · [tasks](incident-visibility/tasks.md) · [test](incident-visibility/test.md) · [review](incident-visibility/review.md) |
| incident-timeline | Append-only timeline, notes, stakeholder status updates, Markdown export | FR-21–27 | built | [spec](incident-timeline/spec.md) · [design](incident-timeline/design.md) · [plan](incident-timeline/plan.md) · [tasks](incident-timeline/tasks.md) · [test](incident-timeline/test.md) · [review](incident-timeline/review.md) |
| action-item | Follow-up action items, cross-incident "my items"/overdue view, Jira hook fields | FR-28–32 | draft | [spec](action-item/spec.md) · [design](action-item/design.md) · [plan](action-item/plan.md) · [tasks](action-item/tasks.md) · [test](action-item/test.md) · [review](action-item/review.md) |
| slack-integration | Slack channel, notifications, slash command/actions | FR-33–36 | draft | [spec](slack-integration/spec.md) · [design](slack-integration/design.md) · [plan](slack-integration/plan.md) · [tasks](slack-integration/tasks.md) · [test](slack-integration/test.md) · [review](slack-integration/review.md) |
| jira-integration | Push action items to Jira Cloud, sync status back, admin config | FR-37–39 | draft | [spec](jira-integration/spec.md) · [design](jira-integration/design.md) · [plan](jira-integration/plan.md) · [tasks](jira-integration/tasks.md) · [test](jira-integration/test.md) · [review](jira-integration/review.md) |
| integration-resilience | Shared async delivery: retry/backoff, "sync failed", manual retry, failure logging | FR-40 | draft | [spec](integration-resilience/spec.md) · [design](integration-resilience/design.md) · [plan](integration-resilience/plan.md) · [tasks](integration-resilience/tasks.md) · [test](integration-resilience/test.md) · [review](integration-resilience/review.md) |

## Suggested build order
1. access-control → 2. incident-lifecycle → 3. incident-roles, incident-timeline, action-item → 4. incident-visibility → 5. integration-resilience → 6. slack-integration, jira-integration.
