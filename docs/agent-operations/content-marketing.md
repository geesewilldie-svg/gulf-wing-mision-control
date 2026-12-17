# Content Marketing Agent
Internal development only. Budget: $0 additional; no posting, ads, sending or joining groups.

The agent uses current reviewed Campaign Manager plans, revision-matched Group Research evidence and Controller-approved copy for each area/language pair. The Controller provides exact source references and wording; there is no automatic translation or invented business claim. The campaign copy strategist, bilingual copy editor, claim evidence reviewer and content duplicate/handoff guard run scoped internal summaries through the persistent worker. All five register in the shared Core/Galaxy/Graph/wallpaper contract when delegated.

## Controller commands
- `content-marketing.brief.save`: campaignId, planRevision, researchRevision, revision, confirm:true, wording array with areaKey, language, body and evidenceRef.
- Read the authenticated operations snapshot's `contentMarketing` section. The exact proposed copy stays private; worker reports omit wording, source references and account.
- `content-marketing.proposal.stage`: campaignId, revision, signature, confirm:true. Stages one ordinary group compliance draft with claimsConfirmed:false after checking exact current scope, policy, matching group/language/area, duplicate wording and uncertain history. Retry is idempotent; no publication permission is granted.
- Campaign Manager may recommend or, after distinct Controller confirmation, queue a content summary handoff; peer policy remains independent.
- Final compliance review, current group rules, duplicate checks and separate external publication approval remain required.

Dedicated authoring UI and live Facebook integration are not included. Use fixtures for testing; no live campaign data is committed. Existing installed build remains unchanged.

## Verification (December 17, 2026)
37 passing Node tests across content (6), group research (7), campaign manager (7), graph/wallpaper (4), compliance (7), and performance (6), using isolated SQLite fixtures; all six modified production modules passed syntax checks. Broader store suite could not launch in the extracted fixture because its CLI dependency was absent; full TypeScript/browser build, device run and live connector remain pending.
