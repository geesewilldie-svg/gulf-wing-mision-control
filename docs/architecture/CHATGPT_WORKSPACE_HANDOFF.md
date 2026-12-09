# NEXUS AI — Shared Workspace Handoff

## Canonical repository
`geesewilldie-svg/gulf-wing-mision-control`

## Working branches
- Existing ongoing integration: `codex/nexus-continuous-build`
- NEXUS AI / REA / JARVIS audit: `feat/nexus-ai-rea-reconstruction`
- Default/main: do not push unreviewed changes here.

## Confirmed status (2026-12-08)
- REA reconstruction architecture scoped, not complete.
- JARVIS M1 recovered from local `jarvis-m1.zip`; original archive preserved.
- Windows Node 26.12.1 audit: initially 68/72 tests passed; temporary extracted test copy patched, then 72/72 passed.
- Patch files are under `docs/architecture/patches/`; patches are **not yet merged into the NEXUS runtime**.
- No production deployment or paid model activation.

## Collaboration protocol
1. Both ChatGPT workspaces connect to the same GitHub repository using their own account permissions. Connections, conversations and memories do not synchronize automatically.
2. Before coding, fetch latest remote branches and inspect open PRs, status and relevant docs.
3. Each worker uses its own feature branch, e.g. `feat/business-<scope>` or `feat/personal-<scope>`. Never share a writable branch between simultaneous workers.
4. Open PRs targeting the integration branch, never directly force-push or overwrite another worker's branch.
5. Record changes, tests, outstanding defects, and next steps in the PR description and docs.
6. Run CI and local tests; request approval for merge/deploy or external side effects.
7. After each completed work unit, update this handoff document or a dated log, so the other workspace can recover the state from GitHub.

## Next engineering actions
- Apply and retest JARVIS patches in a dedicated JARVIS source area or properly licensed package.
- Inventory source provenance/licensing and data contracts.
- Integrate selected model/memory/browser/task interfaces behind feature flags, without replacing existing NEXUS functionality.
- Implement REA website observation -> evidence -> specification -> isolated reconstruction -> tests.

## Setup needed in ChatGPT Business
A Business workspace admin/member with appropriate permissions must connect or authorize GitHub access to `geesewilldie-svg/gulf-wing-mision-control`. This cannot be configured remotely from a different ChatGPT workspace. After connection, instruct the Business-side coding agent to read this handoff file before editing.
