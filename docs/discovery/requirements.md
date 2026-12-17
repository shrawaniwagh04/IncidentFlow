---
status: draft
---

# Incident Flow — Requirements

## 1. Problem statement
> When a production system goes down, engineering teams need to coordinate people, understand what's broken, communicate updates, track actions, and document what happened.

## 2. Scope decisions (from discovery)
| Topic | Decision |
|---|---|
| Users / scale | Single engineering org (single tenant), ~10–200 users |
| Integrations | Slack, Jira (Teams and inbound monitoring webhooks are out of scope for v1) |
| v1 capabilities | Incident lifecycle and roles; timeline and status updates; action-item tracking |
| Platform | Web app + REST API; tech stack decided in system design |
| Authentication | SSO only |
| Jira | Jira Cloud |
| Audience | Internal authenticated users only; no external/public viewers |

**Out of scope (v1):** postmortem generation/review workflow, Microsoft Teams, monitoring/alert ingestion, public status page, multi-tenancy, billing, on-call scheduling/paging.

## 3. Personas
- **Responder**: engineer working the incident; posts updates, completes actions.
- **Incident Commander (IC)**: owns the incident; sets severity/status, assigns roles.
- **Stakeholder**: manager/support/exec who needs status; mostly read-only.
- **Admin**: manages users, roles, integrations, severity definitions.

## 4. Functional requirements

### 4.1 Access and users
- **FR-1** Users sign in via SSO (OIDC/SAML with the org's identity provider); no local passwords. Provider specifics decided in design.
- **FR-2** Roles: Admin, Responder, Stakeholder (read-only). IC is a per-incident role, not a global one.
- **FR-3** Admin can invite, deactivate, and change roles of users. The app sends invite emails (decided 2026-12-17).
- **FR-4** All write actions are attributed to the acting user.

### 4.2 Incident lifecycle
- **FR-5** Any Responder or Admin can declare an incident with title, description, severity, and affected service(s).
- **FR-6** Severities SEV1–SEV4 with admin-editable descriptions.
- **FR-7** Statuses: Investigating → Identified → Mitigating → Monitoring → Resolved (forward and backward transitions allowed; Resolved can be reopened).
- **FR-8** Severity and status changes are allowed to the IC and Admin, and each change records who, when, and an optional reason.
- **FR-9** Each incident gets a unique, human-readable ID (e.g. INC-123).
- **FR-10** Incident has an affected-services list drawn from an admin-managed service catalog.
- **FR-11** Resolving requires a short resolution summary.
- **FR-12** Incidents can be edited (title, description, services) with changes audited.

### 4.3 Roles and people
- **FR-13** Each incident has exactly one IC at a time; the declarer must pick a different user as the initial IC at declaration (decided 2026-12-17; was: declarer is IC by default).
- **FR-14** IC can be reassigned (handoff), recorded in the timeline.
- **FR-15** Users can be added to or removed from an incident as responders, each with an optional role label (e.g. Comms, Ops, Scribe).
- **FR-16** Incident page shows current IC and responders at a glance.

### 4.4 Visibility
- **FR-17** Dashboard lists active incidents (sorted by severity, then age) and recent resolved incidents.
- **FR-18** Incident list supports filter/search by status, severity, service, IC, and date range.
- **FR-19** Incident detail page shows summary, current status/severity, people, timeline, updates, and actions in one view. Stakeholders see status updates only, not the internal timeline (decided 2026-12-17).
- **FR-20** Incident detail updates without manual reload (live updates or polling ≤ 15 s).

### 4.5 Timeline and updates
- **FR-21** Timeline is an append-only chronological log of incident events.
- **FR-22** System events are logged automatically: declaration, severity/status changes, role changes, action-item create/complete, integration events.
- **FR-23** Responders can add manual timeline notes (free text, optional timestamp backdating).
- **FR-24** Timeline entries are not deletable; corrections are made by adding a new entry that references the old one.
- **FR-25** Responders can post stakeholder status updates (message + current status), shown separately from the internal timeline.
- **FR-26** Status updates are visible to all authenticated users, including Stakeholders.
- **FR-27** Timeline and updates are exportable as Markdown (basis for a later postmortem).

### 4.6 Action items
- **FR-28** Responders can create action items with title, description, owner, due date, and priority.
- **FR-29** Action item statuses: Open, In progress, Done, Won't do (with required reason).
- **FR-30** Action items may be created during or after an incident and remain trackable after Resolved.
- **FR-31** Cross-incident view of "my action items" and overdue items.
- **FR-32** Action item changes appear in the incident timeline.

### 4.7 Slack integration
- **FR-33** On declaration, the system can create a dedicated Slack channel and invite the IC and responders (configurable on/off).
- **FR-34** Incident declaration and status/severity changes post to a configurable Slack channel.
- **FR-35** Stakeholder status updates are posted to Slack.
- **FR-36** Slack slash command or action lets users declare an incident and post a timeline note from Slack.

### 4.8 Jira integration
- **FR-37** An action item can be pushed to Jira as an issue in a configured project; the issue key and link are stored on the item.
- **FR-38** Jira issue status changes sync back to the action item (poll or webhook).
- **FR-39** Admin configures Jira connection, project, and field mapping.

### 4.9 Resilience of core actions
- **FR-40** Failure or unavailability of Slack or Jira must never block or fail core incident actions. Failed integration calls are retried, surfaced in the UI as "sync failed" with a manual retry, and logged to the timeline.

## 5. Non-functional requirements
- **NFR-1 Availability:** target 99.9% for the app. The tool must stay usable while other production systems are down (no dependency on the systems being monitored).
- **NFR-2 Performance:** pages load within 2 s at p95; core writes (status change, note) complete within 500 ms at p95, excluding integration calls.
- **NFR-3 Scalability:** supports 200 users and 50 concurrent active incidents without degradation.
- **NFR-4 Audit:** all changes to incident data are immutable-logged with actor and timestamp.
- **NFR-5 Authorization:** role checks enforced server-side on every API call.
- **NFR-6 Secrets:** integration tokens and credentials come from env/secret store, are never in code or logs, and are never shown in plaintext in the UI.
- **NFR-7 Security:** TLS in transit; data encrypted at rest; protection against OWASP Top 10.
- **NFR-8 Usability:** declaring an incident takes ≤ 30 s and ≤ 1 screen; responsive layout for desktop and mobile browsers; WCAG 2.1 AA.
- **NFR-9 Integration isolation:** integration calls are asynchronous, time-boxed, and retried with backoff; they do not share failure fate with core actions (see FR-40).
- **NFR-10 Time:** timestamps are stored in UTC and displayed in the user's local timezone.
- **NFR-11 Observability:** structured logs and health endpoint for the app itself.
- **NFR-12 Data retention:** incident data retained indefinitely by default; no hard deletes of incidents (archive only).

## 6. Primary user flows
1. **Declare:** Responder declares → becomes IC → Slack channel created → team notified.
2. **Coordinate:** IC adds responders and role labels; responders post notes; timeline fills.
3. **Communicate:** IC/Comms posts status update → shown in app and posted to Slack.
4. **Mitigate/resolve:** status moves through stages → resolved with summary.
5. **Follow up:** action items created, pushed to Jira, synced back, tracked until done.

## 7. Assumptions
- A1: The org already uses Slack and Jira Cloud and can provide an admin to authorize integrations.
- A2: The org has an SSO identity provider that supports OIDC or SAML.
- A3: Service catalog is maintained manually by admins in v1.

## 8. Open questions
- Q1: Which SSO identity provider and protocol (Google, Okta, Azure AD; OIDC vs SAML)? **Resolved 2026-12-17: Google via OIDC.**
- Q2: Is hosting constrained (cloud provider, on-prem, data residency)? **Resolved 2026-12-17: AWS, no residency constraints.**
- Q3: Are severity definitions or SLAs (e.g., time-to-acknowledge) already defined by the org? **Resolved 2026-12-17: no; SLAs out of scope for v1.**

## 9. Success criteria
- An incident can be declared, coordinated, updated, resolved, and followed up entirely within Incident Flow.
- The timeline is complete enough to reconstruct what happened without outside notes.
- 100% of action items from an incident have an owner and are visible until done.
- Slack/Jira outages do not interrupt any core incident action.
