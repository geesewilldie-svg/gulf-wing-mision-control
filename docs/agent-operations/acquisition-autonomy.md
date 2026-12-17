# NEXUS autonomous client acquisition and delegated sub-agents

## Status

Development only. No additional paid services, local installation, live account login,
production merge or deployment. Tests use fixture mailboxes, HTML, SQLite and search
responses. A successful fixture send means the code path worked, not that a real
email was sent. ChatGPT's Gmail connection is distinct from the local NEXUS OAuth grant.

## Autonomous operating mode

- The acquisition agent creates named task-specific helpers (Prospect Navigator,
  Delivery Reconciler or Reply Review Specialist) only when a worker need occurs.
  Discovery is periodically delegated, rotates authorized offers and uses the existing
  local SearXNG adapter, if explicitly enabled. The verifier reads only exact approved business
  source hostnames with the existing DNS-pinned, read-only HTTPS bridge; static HTML must
  contain a public same-domain inquiry role mailbox, approved locality, and relevant
  business activity. Restricted platforms, personal addresses, ambiguous or hidden
  contacts, redirects, and anti-solicitation statements are rejected.
  Website publication is neither buying intent nor consent. Unknown source domains
  remain candidate suggestions until approved; the verifier does not crawl indiscriminately.
- Qualification checks source, area and offer without assuming intent; a manually
  reviewed lead is not overwritten. A current delegated campaign can send tailored
  plaintext messages using Gmail, with actual source detail, approved offer,
  identifiable sender, business postal address and a reply-based opt-out.
- The Gmail adapter uses official fixed OAuth/Gmail API endpoints, refreshes a local
  tenant-bound encrypted credential, verifies the authenticated mailbox, and sends
  one message per bounded cycle. Follow-ups share the original Gmail thread and
  Message-ID references. The default sequence is initial + up to two messages
  four and six calendar days after prior confirmed receipts. Clear positive/later
  replies can receive one routine response per prospect if authorized; pricing,
  complex questions, and ambiguous/automated responses go to management.
- Before every outbound action the worker checks prior conversation, contact
  suppression and inbound messages (including sender-specific search and the known
  thread). A reply stops scheduled follow-ups; declines, opt-outs and bounces
  suppress the contact across the portfolio. Inbox errors block dispatch. A
  durable outbound reservation is committed before the provider request so an
  uncertain send or worker crash is held and reconciled against the sent mailbox,
  not blindly replayed. Native receipt records never use prior manual attestation.
  Provider acceptance is not a guarantee of inbox delivery.
- Campaign limits (development defaults/ceilings, not user-approved campaign volume):
  up to ten attempts per UTC day per company, 20 across companies, 50 attempts per
  campaign, 30-day maximum campaign period. Each attempt—including uncertainty—
  counts. All campaigns start disabled until explicit authorization. Zero additional
  discretionary spend. Existing workers and company/global emergency stop remain
  authoritative. Ended campaigns can poll known threads for 30 days if not manually
  disabled or paused; maintain and monitor the real mailbox for opt-outs regardless.

## Operator activation gates (do not enable against real contacts yet)

1. Verify the local app's dedicated authorized business mailbox and approved sender
   identity, current offers and specific areas, source domains, actual physical
   postal address, approved channel and message limits. Check applicable rules
   (including recipient-specific restrictions and platform policies). US commercial
   email guidance: https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business
2. Use the existing authenticated vault `credential.save` API with an authorized
   local OAuth configuration JSON (`clientId, refreshToken, clientSecret` if required).
   Grant only needed Gmail send and read scopes; creating the OAuth grant is an
   operator step, not something this code silently performs. Never put credential
   values in Git, job payloads, or public notes. Confirm authorized OAuth project,
   account access and limits; this code cannot guarantee Google will approve the grant.
3. Configure company agent as autonomous through the existing Controller and
   approve the campaign via `acquisition.campaign.save`: `enabled:true,
   authorized:true,channel:"gmail",offers:[...],areas:[...],postalAddress,
   credentialRef,dailyLimit,totalLimit,endAt,rulesVerified:true,
   allowReviewedColdEmail:boolean,allowRoutineReplies:boolean,pollMinutes:30`. The authorization
   is bound to the current profile revision and sender; changes invalidate it.
   If cold outreach is not explicitly granted, only opted-in prospects qualify.
   Set `enabled:false` to disable immediately. This command is Controller-only.
4. Verify local server and worker on a safe staging installation with a test/sink
   recipient; enable `NEXUS_ACQUISITION_LIVE=enabled` **only after separate owner
   release approval**. Non-test provider access additionally requires valid
   credentials. Configure `NEXUS_ACQUISITION_SEARCH=enabled` and
   `GW_NEXUS_SEARXNG_PORT` for approved local search; provider configuration is not
   created by this code. Campaign approval creates a private root summary schedule
   at the configured interval (default 30 minutes, 15–60 allowed), unless a schedule
   already exists. Disabling a managed campaign also disables its schedule. The local worker must remain
   running for polling, dispatch and follow-ups. Do not send real campaign mail
   until read/send/opt-out receipt reconciliation has been verified.

Gmail API documentation: https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send
and https://developers.google.com/workspace/gmail/api/guides/threads .

## NEXUS-wide sub-agent inheritance

Any registered agent's trusted worker can create and name its own sub-agents
using `delegateSubagentForJob` and enqueue independent work via
`queueSubagentForJob`. The live worker lease is required, and exact parent company,
division, capability, current execution mode and $0 budget are inherited. A parent
approval does not approve a child job. Child names are human-readable and can be
selected by the agent; stable internal IDs derive from tenant, parent and task key.
A child cannot acquire credentials or campaign send authority through its name.
There are up to four direct active children, 64 active per company, 128 retained,
and three levels of delegation. Pause/revocation of ancestors blocks descendant work;
retirement cascades and retains audit history. Children can themselves delegate
within the same limits.

Authenticated Controller commands `subagent.create`, `subagent.pause`, and
`subagent.retire` expose the policy. The worker SDK is available to all registered
logical workers; acquisition demonstrates autonomous demand-driven delegation.
Not every existing deterministic worker has an independent reasoning policy for
deciding when delegation is useful. The existing Sales & Agents roster reads
these names dynamically. The snapshot's `agentGraph` exposes stable nodes and parent
edges for Core/Galaxy/Graph/wallpaper; graphical renderer integration, client controls
for campaign configuration and separate child pause/retire, and on-device smoke tests
remain open.

## Release verification

The combined Node/SQLite test suite covers scope, verified contact evidence,
simulated OAuth, mailbox identity, MIME/thread receipts, reservation/reconciliation,
deduplication, replies, opt-out, expiry, limits, fixture worker discovery-to-send-to-
follow-up, delegation identity/inheritance, and existing operations regressions.
Full Next build, browser rendering, workstation acceptance and actual Gmail/SearXNG
connectivity remain unverified. No live social DM, SMS, phone, or email was sent.
