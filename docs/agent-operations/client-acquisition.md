# NEXUS Client Acquisition

**Updated development contract:** See [Autonomous acquisition and sub-agents](acquisition-autonomy.md) for the subsequent native Gmail adapter, campaign-gated automation, source verification, and delegated sub-agents. The original assisted-only increment below remains available when no campaign is authorized; its earlier adapter limitations do not describe the new fixture-tested native adapter.

**Development increment; not deployed.** A company-scoped worker in the existing Agent Operations / Sales workspace. Existing jobs, CRM, policy, approved offers, worker leases, and audit stay authoritative.

## What the worker does

- Adds the 17th logical worker, `client-acquisition`, with no new paid service and no schema replacement. Existing companies receive the worker on restart in supervised mode; their current policy and data are preserved.
- Builds prospect queries from the selected company's approved services and territory. Optional discovery uses the existing local SearXNG provider, limited to four searches and eight candidates per search. Search results are **unverified candidates**, not prospects ready for contact. No automatic website crawling, purchased lists, or guessed contact information.
- Captures reviewed business-source records with offer, service segment, public business-inquiry email, source URL, location and a verified detail. Reuses the CRM's duplicate review and qualification workflow; it does not infer buying intent from a search snippet.
- Tailors an initial business email draft by the reviewed detail and service segment, including residential, hospitality, commercial, yacht/marine, passenger-cabin aviation, landscape, laundry, co-hosting and technology. Only an explicitly configured offer can be promoted. No unapproved pricing, insurance or service promises.
- Prevents acquisition drafts for the same business email if another company already has an active conversation or suppression. The rule is intentionally conservative: shared inboxes may require owner resolution.
- Prepares two proposed follow-ups, four calendar days after confirmed initial delivery and six days after the confirmed first follow-up. These intervals are development defaults, not a live campaign authorization. The sender reviews the exact follow-up draft; an operator-attested delivery receipt is needed before the next step. Uncertain delivery stops progression.
- Records reviewed inbound reply dispositions, creates assisted responses, stops the follow-up sequence immediately, and suppresses declined, bounced or opted-out contacts. Quote questions/custom matters remain for management review.
- Exposes acquisition evidence, threads, replies, discovery results and a presentation-neutral neural node descriptor in the authenticated operations snapshot. The existing Sales & Agents roster and worker scheduler can queue the acquisition summary; custom observation/receipt/reply actions are API-level only in this increment. Core/Galaxy/Graph/wallpaper renderer bindings are **not yet implemented**.

## Development operator contract

Configure the existing company profile with its verified mailbox, approved comma/semicolon-separated offer names and service territory. The default pilot does not assert any of this. Create subsidiary companies only upon owner direction. Avoid storing or submitting real customer records in this public repository or test environment.

Queue the new worker with `job.create`, agent `client-acquisition`, action `summary`, payload `{}`, and a unique dedupe key. The existing Controller review and worker flow applies. An internal summary schedule can use the existing `schedule.save` command. For discovery only, set `NEXUS_ACQUISITION_SEARCH=enabled` and the configured `GW_NEXUS_SEARXNG_PORT` to the existing permitted local provider in a non-test environment; otherwise the worker reports configuration-required. Test workers never request live search. Verify provider permission and policy before enabling. Search queries must contain only publicly usable territory and offer information.

Use the authenticated existing operations API with company tenant and Controller pairing. New commands:

- `acquisition.observe`: records array (1–100), each containing `name,email,location,segment,offer,detail,sourceUrl,businessContactConfirmed:true`. Confirms an operator reviewed the source; this is not externally verified by the engine.
- Review/qualify and assign the lead via existing `lead.save`, then queue `communications` / `draft` and use existing `draft.approve` for assisted review. Generic preexisting conversations are not retroactively treated as acquisition drafts.
- `acquisition.receipt`: `leadId,step:0|1|2,state:confirmed|uncertain,receipt`. Enter only an actual observed external delivery reference obtained through the authorized sending channel; no provider delivery is independently verified here.
- `acquisition.followup.review`: `leadId,step,digest`, where digest is SHA-256 of the exact current follow-up draft body. Approval is invalidated by company policy changes.
- `acquisition.reply`: `leadId,event,message,disposition` (interested, price, later, declined, opt-out, bounce, other). Use the actual inbound event ID and reviewed disposition. An ordinary existing `response.record` also stops acquisition follow-up.

No live email, DM, phone, SMS, service-form submission or calendar booking dispatch is provided. Before authorizing live outbound communication, configure permitted sending identities/channels, offer/geography, campaign limits, current legal/platform rules, business address and opt-out handling, reply monitoring, provider idempotency and receipt reconciliation. The owner retains emergency stop. The engine never claims a send from a draft, candidate, or export.

## Verification and release

Node built-in unit/SQLite tests exercise the existing worker queue, scope, candidate provider fixtures, duplicate imports, personalized drafts, receipt sequence, exact follow-up review, reply stops, suppression across companies, pause and uncertain delivery. No live provider or production company data is used. The full Next.js build, browser rendering, physical laptop integration, live search provider, sending adapter and background inbox monitoring remain release gates. Do not merge or deploy without owner approval.
