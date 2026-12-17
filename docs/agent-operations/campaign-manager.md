# NEXUS Campaign Manager — development checkpoint

Campaign Manager coordinates the existing Client Acquisition, Client Success & Retention, Campaign Compliance, Performance Analyst and Group Research workers using the company-scoped operations registry. It runs internal analyses only. It and its four named child workers never send messages, publish posts, buy ads, activate an outreach campaign, or inherit another agent's authorization.

## Operator workflow

1. Choose the company in Agent Operations. In **Agents & jobs**, queue or schedule the Campaign Manager summary; it uses the existing persistent job queue, local worker, approvals and inherited pause. Default mode is supervised.
2. An authorized root run creates/reuses Campaign Planning Coordinator, Schedule & Duplicate Guard, Agent Handoff Coordinator, and Executive Campaign Reporting Analyst. Each child has a narrowly scoped summary. View results in **Persistent jobs and schedules**.
3. Create or revise an internal campaign plan through the existing authenticated Controller operations POST command `campaign-manager.plan.save`. This increment uses the existing jobs interface and private Controller API; there is not yet a dedicated plan-entry screen. Synthetic example:

```json
{
  "tenant": "gulf-wing-cohosting",
  "op": "campaign-manager.plan.save",
  "id": "sample-cohosting-december",
  "revision": 0,
  "title": "Rental owner introduction",
  "objective": "acquisition",
  "channel": "facebook",
  "audienceKey": "rental-owners-fl",
  "offerKey": "cohosting",
  "startAt": "2026-12-18T12:00:00-05:00",
  "endAt": "2026-12-19T12:00:00-05:00",
  "status": "reviewed",
  "goalLeads": 20,
  "goalWins": 4,
  "draftIds": []
}
```

Use stable, lowercase campaign/channel/audience/offer identifiers (letters, digits, dash or underscore). Start/end use exact ISO timestamps with explicit timezone offset; the system stores UTC instants. Goal counts can be null. Plan statuses are draft, reviewed, paused and archived; reviewed means an internal calendar review, not posting permission. Review requires the current revision. Archival is permanent. Distinct reviewed plans cannot overlap in the same channel/audience/offer scope, including across companies; an active compliance draft cannot be reserved by two overlapping reviewed plans within a company. This exact-key guard depends on consistent identifiers, not semantic detection of every possible duplicate. Collision errors do not reveal another company's plan. Existing platform-specific compliance and outreach dedupe remain necessary.

4. The manager lists due/closed handoffs: Group Research for a current Facebook brief from two days before start until end; compliance review from one day before start until end; client-success review within a retention campaign; manual acquisition/recruitment/community review within those respective campaigns; performance review after end. A root or child run never queues peer work. To request an allowlisted internal peer handoff, the Controller confirms the exact current plan revision:

```json
{
  "tenant": "gulf-wing-cohosting",
  "op": "campaign-manager.handoff.queue",
  "id": "sample-cohosting-december",
  "revision": 1,
  "phase": "compliance",
  "confirm": true
}
```

Only group research, compliance, retention and performance summary handoffs can use this command. Acquisition remains manual-only because the root acquisition job may have independently authorized sending. Handoffs pass the peer's ordinary job policy and reuse unfinished company-wide peer summary work where available. The receipt identifies the exact internal job; it is not evidence of publication or successful execution. Repeated requests return the same receipt for the plan revision/phase. Pausing or editing a plan blocks new stale handoffs, but does not cancel independently authorized company-wide peer analysis already queued. Campaign Manager's pause does not alter any independent peer's authority.

5. Link active company compliance drafts by their IDs. The manager also reports current Group Research brief status and matched-candidate counts; these do not establish posting permissions. The manager reports linked drafts' current evidence state, never treats reviewed plans as permission, and flags missing, held or archived evidence. Match Performance Analyst reports to the stable plan ID and same channel key; only whole reporting periods within the plan window are shown. Goal progress is unknown unless there is exactly one unambiguous full-window observation. No overlapping attribution totals, estimates presented as actual revenue, budget authorization, or automatic external actions are produced.
6. Private Controller snapshot `campaignManager` contains plans, due states, receipt statuses, peer policies and evidence-backed results. Scope remains company-specific. Shared graph replaces the planned Campaign Manager placeholder with the actual registered worker and connects its four children and coordinated peers in Core, Galaxy, Graph and wallpaper. Peer role edges are informational, not permission inheritance, and use the existing renderer contract. The installed wallpaper must receive and validate a fresh graph in physical-device acceptance.

## Verification and release boundary

Run `npm run test:operations` and `npm run typecheck` in a disposable checkout, then verify the actual Controller browser, desktop/mobile layouts and wallpaper. The tests use fictional companies, plans and metrics. This checkpoint introduces no paid software, no new secrets, no provider connectivity, no live publication or outbound messages, and no production authorization.
