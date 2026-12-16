# Agent Operations security and reliability follow-up

Reviewed the published draft at `8f5c75e`. Two new regression tests failed against that source while its existing 37 core tests passed. The fixes do not enable any new execution permissions, live channel, account, spending or deployment.

## Stop cancels outstanding review grants

Previously, company/global stops blocked queued and running jobs but left jobs awaiting approval and their approval cards outstanding. Stops now also block approval-waiting jobs, revoke pending/approved grants for affected unfinished jobs in the same transaction, and audit the number revoked. Completed jobs retain their historical approval decisions. Company-only stops leave other companies' grants intact; a global stop applies across companies. Releasing a stop does not revive stopped work. Create a fresh request and obtain its required review.

## Browser replies prove the current request

Previously, the worker checked the reply signature, job ID and command hash but not the current request nonce, lease, company, session or expiry. A stale signed reply could therefore satisfy those checks if encountered during recovery or reconnect.

The companion now includes all request bindings in its signed reply. The worker verifies them, checks the deadline and action type, validates the reported HTTPS URL and uses timing-safe signature comparison. Receipt streams are capped at **16,000 bytes** and cancelled when oversized. Invalid, stale, foreign or uncertain replies keep the job uncertain and never trigger automatic browser replay. No live exploit or customer incident was observed; reproduction used synthetic loopback fixtures.

At installation, restart the worker and companion together. Older replies lack the new bindings and fail closed; do not weaken validation to accept them. This review did not restart any live service or active Codex session.

## Evidence

- `npm run test:operations`: **41 passed**, zero failures/skips. New cases cover scoped/global cancellation with historical preservation, signed wrong nonce/lease/company/session/deadline, oversized replies, stream cancellation and exact deadline expiry.
- `npm run build -- --webpack`: passed; existing `unpdf` warning remains.
- `npm run typecheck`: passed.
- `npm exec --yes --package eslint@9.39.1 -- eslint --config eslint.operations.config.mjs lib/operations scripts/operations`: passed; npm reported that this pinned lint-tool version is deprecated. No runtime dependency was added or changed.
- `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium npm test -- --reporter=line tests/agent-operations.spec.ts`: **12 passed**, including the actual signed companion, browser input/Escape stop, import workflow and company-isolation checks on desktop/mobile.

The earlier 94-case broader regression run remains historical evidence in `verification.md`; it was not rerun or relabeled as a new result in this follow-up. Native OS control, live mailbox/social/registration adapters, workstation installation and production acceptance remain gated or incomplete as documented in `implementation-status.md`.
