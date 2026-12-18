# NEXUS Agent Operations and Sales

This increment extends the existing authenticated Nexus console under **Sales & Agents**. It is not a replacement application and does not activate live business automation. Read [implementation scope](implementation-status.md), [operator setup](operator-runbook.md), [channels](channels.md) and [verification](verification.md).

## Architecture and existing integration

- Existing Controller pairing is the owner/admin boundary. Display and unpaired sessions cannot access the new private API. A Controller administers all local company tenants; this does **not** introduce separate employee/customer login or per-company user accounts. Do not give owner Controller pairing to subsidiary employees.
- `lib/operations/store.mjs` is the common local policy, persistence and orchestration engine for all logical division workers. It uses the same Node 24 built-in SQLite approach as Foundation, with a separate operations schema so existing Foundation migrations and jobs remain intact. Every business record, job, approval, source, account, secret and audit read/mutation is scoped to a company key.
- Existing Foundation/coordinator and `lib/server/agent-router.ts` remain the NEXUS AI integration. Their Ollama/provider policy is preserved. New operations jobs use deterministic local functions; they do not purchase model subscriptions, silently enable paid gateways, or claim independent LLM reasoning. The assistant now answers the exact local query **Show sales operations status** in the Co-hosting scope without a model call. Company records are not injected into external model prompts.
- `scripts/operations/worker.mjs` is a persistent process sharing the same engine and database as Next. The browser never schedules business work. The director summary coordinates idempotent qualification/draft review jobs for eligible current prospects; every child job independently passes its own agent policy, and responded/suppressed/won/lost prospects are skipped. SQLite immediate transactions serialize claims and mutations across independent processes; leases, idempotency digests, approval expiry and bounded internal retries survive a restart. A missing/expired browser receipt is uncertain and is not automatically retried. Worker failure details are redacted.
- Business data lives below `GW_SYNC_DATA_DIR/operations/NEXUS_OPERATIONS_ENV/`. The default environment is `test`. Test/staging/production have separate database, vault and browser directories. Changing a UI label cannot switch databases.
- Existing `business.json`, Foundation, campaign plans, local AI, voice, integration receiver, branding and pairing are not migrated or overwritten. Existing non-test Lead records from the original Co-hosting pilot can be prepared as an official-format CSV in the UI, then reviewed through the importer; the original workspace stays authoritative for existing estimates/jobs.
- The signed website service API uses separate per-company service keys, independent of Controller pairing and the existing employee-app receiver keys. It records inbound requests and queues a qualification review idempotently.
- The visible opt-in companion drives an isolated business Chromium profile. It exposes only a loopback signed command bridge. It cannot use an arbitrary shell, access the personal browser profile, send POST forms, create accounts, publish content, approve itself, or control the Windows desktop. Native OS mouse/keyboard automation is **not implemented**; see the status report.

## Data and policy invariants

Company facts are owner-supplied verified facts, never facts invented by a model. The pilot starts with a name but no asserted mailbox, territory, services, insurance or licenses. Fill these accurately before outreach. Default discretionary spend is permanently $0 in this subsystem. Existing historical marketing proposals are not spend authorization.

Every worker has one capability, an execution mode and a pause control. Unknown actions fail closed. Supervised and approval-required modes require an exact payload/policy-digest approval, expire in 30 minutes, and are checked again when claimed/executed. Autonomous mode applies only to allowlisted internal operations; desktop always needs exact approval. Policy changes invalidate stale approvals. Global emergency stop blocks queued/running work and revokes companion sessions. It cannot undo an external action already performed; that is why no live dispatch adapter is enabled here.

The vault uses AES-256-GCM with company/reference-bound associated data and a private local master-key file. Normal snapshots never expose ciphertext or secret values. Password generation uses 32 cryptographic random bytes. Rotation overwrites the named encrypted reference; revocation removes it. This protects a copied database without its key, not a compromised host account. Windows owner ACL acceptance and deployment backup custody must be verified locally. Never put a key or business data in this public repository.

CSV/page/email text is untrusted data. It cannot select a worker action or approve permissions. There is no evaluation of imported instructions. Browser commands are structured, HMAC signed, expiring, session-bound and nonce protected. Domain guards enforce HTTPS/443 and exact hostnames, reject private/special addresses, and pin a checked DNS address for the actual HTTPS read. Non-read methods, service workers, popups and WebSockets are blocked; responses are bounded. This intentionally limits compatibility with interactive sites.

## CRM and government records

CSV header contract: `license_id,name` required; optional `email,phone,address,issued_date,status,source_url`. Dates are ISO calendar dates. Maximum 1 MB, 1,000 records and 4,000 characters per CSV cell. Source/agency is required separately; government source URLs are retained as evidence, not fetched or treated as verified government ownership.

Source identity is company + exact issuing-agency label + license ID. Use a stable agency/jurisdiction label to refresh the same dataset. Same source/license rows are unchanged or refreshed by digest; conflicting duplicate license rows block apply. Exact email or normalized business-name + address matches enter review rather than silently merging. An owner can link the source or confirm a distinct business. Newly licensed means an actual supplied issue date lies between the selected cutoff and today's UTC date; first seen in Nexus does not imply newly licensed. Dates and the importing workstation clock require accurate source/time configuration.

Government facts retain source, license ID, issue/status, observation time and URL independently of prospect qualification, opt-out, ownership and pipeline. Applying a preview rechecks its token against source matches and current lead revisions inside a transaction. Repeating an import does not add duplicate leads. Reviewed consolidation archives the original record and relinks source/message records, preserves suppression and blocks conflicting conversations/handoffs. It does not physically erase history.

Qualification weights default to intent 35, coverage 20, service fit 20, luxury/multi-property/recurring potential 15 and recency/source quality 10. Owner-configurable integer weights total 100. Priority >=75; review 50–74; below 50 research-only. Source names alone do not assert purchase intent, local coverage or licensing.

A draft requires a qualified/reviewed lead (50+), a conversation owner, and no opt-out. One deterministic initial conversation per lead prevents concurrent duplicate drafts. Mailbox/services/recipient/address customize the draft using approved fields. An explicit human approval is still required before exporting an `.eml`; export is not delivery. Responses stop follow-up and require human takeover. Suppression is checked again at export. There is no automatic unsolicited dispatch, scheduling invitation, procurement bid, contract or price commitment. Won prospects produce an assisted Service Pro handoff record only; no authoritative employee backend job is fabricated.


See [the follow-up security review](security-review.md) for approval revocation on stop and request-bound, size-limited signed browser replies.

## Content Marketing
See [Content Marketing Agent](content-marketing.md) for the private bilingual wording and compliance handoff workflow.

## Recruitment
See [Recruitment Agent](recruitment.md) for assisted applicant inbox and private response drafts.
