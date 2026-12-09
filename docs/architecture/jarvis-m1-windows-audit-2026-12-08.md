# JARVIS M1 Windows compatibility audit — 2026-12-08

Source: owner-owned local archive C:\Users\geese\Downloads\jarvis-m1.zip. Original archive preserved. Archive contains 37 entries including TypeScript coordinator, policy/broker, memory, browser, model adapters, server, UI, and tests.

Environment: Windows, Node v26.12.1. Read-only inspection plus tests run from an extracted temporary copy under %TEMP% (JARVIS_HOME isolated). No production deployment or provider calls authorized.

Command: npm test
Results: 72 total; 68 passed; 4 failed; exit code 1.

Failures:
- tests/core.test.ts:27 write task completes only after independent readback — actual paused vs expected completed.
- tests/core.test.ts:223 cancel stops process tree — timed out waiting for condition.
- tests/core.test.ts:246 shell structured argv — actual uncertain vs expected ok.
- tests/core.test.ts:272 emergency stop works without coordinator — timed out waiting for condition.

The failure cluster suggests Windows-specific shell/process behavior and/or path authorization differences; root causes are NOT yet established. Do not disable authorization, verification, or emergency-stop checks to make tests pass.

Existing NEXUS components observed locally: components/nexus-assistant.tsx, nexus-voice.tsx, memory-vault-status.tsx, nexus-agent-activity.tsx, rea-*; docs/nexus-jarvis-capability-plan.md. NEXUS remains the primary application; do not overwrite its existing systems.

Integration gate:
1. Reproduce each failure individually and inspect its test and implementation.
2. Fix Windows path handling and process tree control in an isolated worktree/copy.
3. Re-run all 72 tests on Windows; add regression coverage for Windows-specific cases.
4. Inventory JARVIS API and data contracts versus existing NEXUS adapters, document mapping, provenance and license.
5. Integrate selectively behind disabled-by-default feature flags; validate existing NEXUS test suite.
6. No deploy, external provider enablement, paid calls, or destructive actions without separate approval.

Status: audit performed; JARVIS Windows test suite FAILING; integration NOT COMPLETE.
