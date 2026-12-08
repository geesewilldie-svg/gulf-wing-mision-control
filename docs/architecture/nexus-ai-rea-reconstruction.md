# NEXUS AI / REA Website Reconstruction — implementation track

Status: scoped; not complete or deployed. Base: codex/nexus-continuous-build.

## Objective
Extend the existing REA (Reverse Engineer Anything) integration to inspect publicly observable websites and, where authorized, authenticated application workflows; derive an evidence-backed specification; generate an independently implemented frontend, API, and database; test in an isolated local environment. Do not imply private backend source or database contents can be recovered from public pages.

## Preserve existing work
Keep scripts/setup-rea.mjs, scripts/rea-runtime, app/api/sync/rea/target/*, lib/server/rea-*, and existing history/receipts. No wholesale rewrite. Existing setup stages the pinned rea-agents package without executing the REA CLI/MCP.

## Phased implementation
1. Inventory REA, assistant, model routing, memory, voice, and any Jarvis-named files; identify provenance and licensing before reuse.
2. Add a read-only, browser-based site observation pipeline with bounded crawl depth, page capture, UI states, public network metadata, provenance, and explicit scope. Do not circumvent authentication, access controls, bot defenses, or rate limits.
3. Generate a structured reconstruction specification separating observed behavior from inferred backend design.
4. Generate original frontend/backend/database scaffolds in a sandbox; never copy secrets or private data.
5. Run deterministic build, lint, unit, integration, accessibility and browser tests. Require human approval before production deployment, irreversible changes, or access to external accounts.
6. Expose a NEXUS AI workflow: URL -> observe -> evidence -> spec -> build -> test -> review. Support checkpointing, cancellation, budgets, and audit trails.

## Acceptance criteria
- Public sample website can be observed and traced to evidence.
- Original working sample app generated with frontend, API and database migrations.
- Tests run in isolation and produce a reproducible report.
- No privileged external actions without authorization.
- Existing REA flows and Mission Control tests remain green.
- Jarvis-related code inventoried and license/provenance checked before integration.

## Current evidence
- Existing REA setup launcher: Setup-Nexus-REA.cmd
- Existing REA endpoint: app/api/sync/rea/target/route.ts
- Existing offline snapshot inspection: lib/server/rea-offline-inspection.ts
- Jarvis code presence not yet verified.
