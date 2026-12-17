# NEXUS Group Research — development checkpoint

The Group Research root supports Campaign Manager for Facebook group research; its four registered children are Regional Group Scout, Bilingual Audience Analyst, Group Evidence Verifier, and Group Duplicate & Handoff Coordinator. This internal agent costs no additional software fees and is not a live Facebook integration.

## Operator workflow

1. Create a draft or reviewed Facebook campaign in Campaign Manager. In the existing authenticated Controller operations API, save a research brief tied to the exact company and campaign revision. Research briefs are not outreach permission. Synthetic example:

```json
{
  "tenant": "gulf-wing-cohosting",
  "op": "group-research.brief.save",
  "campaignId": "sample-recruitment",
  "planRevision": 1,
  "revision": 0,
  "areas": [
    {
      "key": "example-area",
      "label": "Example Area"
    }
  ],
  "languages": [
    "en",
    "es"
  ],
  "topicTags": [
    "jobs",
    "cleaners"
  ],
  "account": "example-account"
}
```

Use stable area keys, human-readable geographic labels, and requested English (en) and/or Spanish (es). Supported topic keys: vacation-rentals, property-management, homeowners, local-business, jobs, cleaners, community. The brief's intent derives from the campaign objective. Campaign edits require a fresh brief revision; paused/archived campaigns have inactive briefs.

2. In Agent Operations > Agents & jobs, queue or schedule the Group Research summary. Existing approval rules, leases, pauses, and child task authorization apply. The agent constructs scoped, assisted public-search queries for the requested geography, topic, and language. A human with approved access must perform searches or supply an authorized export. Live Facebook searching, scraping, group joining, platform sign-in automation, collecting private group members, messaging and publishing are not enabled.
3. Record only permitted group metadata based on actual operator inspection or an approved group export. No member lists, personal contact information, private post content, login secrets or sensitive data are required. Synthetic example:

```json
{
  "tenant": "gulf-wing-cohosting",
  "op": "group-research.observation.record",
  "target": "https://www.facebook.com/groups/fixture-example/",
  "name": "Example recruitment group",
  "areaKeys": [
    "example-area"
  ],
  "languages": [
    "en",
    "es"
  ],
  "topicTags": [
    "jobs",
    "cleaners"
  ],
  "intents": [
    "recruitment"
  ],
  "visibility": "public",
  "source": "controller-inspection",
  "reference": "Internal inspection reference",
  "observedAt": "2026-12-17T12:00:00Z",
  "verified": true,
  "revision": 0
}
```

Canonical exact Facebook group-root URLs dedupe mobile/desktop and case variants; deep post links, arbitrary hosts and query strings are rejected. Choose area, language and topic based on evidence; empty languages indicate unknown. Relevant intents service/recruitment/community are not posting permissions. Evidence older than 30 days is stale. A correction requires the current revision and a newer observation; replaying identical evidence is idempotent. The approved-source/verified assertion is operator attestation, not proof of independent platform verification.

4. Rerun Group Research. Existing compliance drafts, stored group rules and historical outcomes form the known-group list, but they do not prove a group's current audience, location or language. Unresearched targets appear as metadata-verification hints; candidates require matching area, topic and intent, with separate language and freshness status. New-to-company-records is not a claim that a group is newly created or unknown to Facebook. Candidates never constitute posting clearance. Current account-specific rule evidence, membership and history checks come from Campaign Compliance; unresolved pending/uncertain receipts are held for review. The compliance agent must still validate exact drafts.
5. Campaign Manager now carries brief scope, counts and a Group Research internal handoff due two days before the campaign start. After a reviewed plan and current brief exist, a confirmed Controller handoff of phase `group-research` uses the ordinary peer summary job and dedupe/approval policies. Autonomous campaign or research jobs cannot send, join, post, spend, or change peer policies. The root/child summaries are bounded; raw evidence references and sender account labels stay in the private Controller snapshot. Larger result sets show limits, not fabricated completeness.
6. Shared agent registration replaces the planned Group Research placeholder and links the registered node to Campaign Manager and the four child specialists on Core, Galaxy, Graph and wallpaper. Actual physical wallpaper refresh and device verification remain separate.

## Release boundary

Run the full operations and TypeScript suites on a disposable checkout, then test populated Controller screens and installed wallpaper. No dedicated research entry GUI or authorized live discovery connector is added by this checkpoint. No production merge, deployment, paid data provider, platform account change, external messages or actual publication is authorized.
