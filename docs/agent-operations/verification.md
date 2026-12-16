# Verification record

Source base: `42d7945ca5587145bc91e6ccc65395777c5c1d3f`. Final implementation source: `a3b4230fdba25d7c8bce09e2cfe27cdd1a791252`. See the results below and `verification-results.json`. All data used in new tests is fictional and stored in disposable private roots. No existing business runtime or credentials were supplied to tests.

Commands:

```sh
npm ci --no-audit --no-fund
npm run test:operations
npm run build -- --webpack
npm run typecheck
npm exec --yes --package eslint@9.39.1 -- eslint --config eslint.operations.config.mjs lib/operations scripts/operations
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium npm test -- --reporter=line tests/agent-operations.spec.ts tests/nexus-brand.spec.ts tests/nexus-spacing.spec.ts tests/agent-router.spec.ts tests/foundation.spec.ts tests/business-workflow.spec.ts tests/cohosting-pilot.spec.ts tests/gulf-wing-inbox.spec.ts tests/assistant-shell.spec.ts
```

`test:operations` uses Node `--test-isolation=none` to display every individual scenario on this runtime; without that flag this restored environment reports only the file wrapper. Coverage includes multi-process SQLite claims/restarts; company/environment boundaries; approval invalidation before and after claim; zero budgets; unknown actions; idempotency; source refreshes; malformed CSV; conflicting licenses; reviewed duplicate handling; opt-outs; ownership; responded leads; unknown/paid/trial registration; vault encryption/rotation/revocation; expiring/replayed/revoked browser requests; public DNS guards; deterministic worker error redaction; scheduling; offline heartbeat; snapshot integrity and reopening.

Browser tests use the actual built app and Controller/display/unpaired sessions, a separate disposable pairing file and a synthetic dedicated website key. They exercise signed event replay and tenant rejection; real import/qualify/approve/persistent-worker/draft/export flow; populated desktop/phone screenshots; and the actual signed loopback companion running isolated Chromium navigation, mouse click, text fill, keyboard actions and Escape revocation against intercepted fictional pages. Fixture-only headless/URL injection is rejected outside the test environment. They do not prove live Windows physical cursor control, a hosted website, mailbox delivery, real signup, service-worker-heavy sites or device hotkey acceptance.

The repository has no existing lint script. A scoped ESLint check is supplied for the new operations JavaScript; TypeScript checks the new React/API code. Existing Next webpack emits a warning from `unpdf` importing `import.meta` directly. The first build failed because the restored original dependency cache lacked PostCSS; clean locked installation in the isolated worktree repaired that cache. An initial browser invocation overlapped build completion and could not find build metadata; it was rerun after the completed build. These infrastructure attempts are not recorded as passed application tests.

No full-suite pass, production migration, third-party connectivity, delivery, native-device or 24/7 claim should be inferred from this targeted validation.

## Final results

- **37 operations/security/recovery tests passed**, zero failed/skipped. Includes simultaneous first-start migrations; independent worker claims; company/environment-bound review tokens; large approval queues retaining exact payloads; credential boundaries; blocked paid/trial/unknown signup; signed transport receipts; uncertain-outcome non-replay; revocation; stopped sessions; and snapshot integrity.
- **94 broader desktop/mobile regressions passed** on source `74e69db`: Foundation, provider router/error handling, assistant shell, estimates/job acceptance, co-hosting pilot, signed inbox, branding, spacing and operations.
- **12 focused desktop/mobile checks passed again on final implementation source** after approval-window, portable-fixture, pilot-only legacy-read and test-record exclusion refinements. This includes private draft clearing, delayed file-read fencing, the actual signed Chromium companion and Escape shutdown. These overlap the broader scenarios; do not add the two browser counts as unique cases.
- Production webpack build, TypeScript and scoped JavaScript ESLint passed. The pre-existing `unpdf` warning remains. Connection diagnostics, launcher decisions and signed receiver/recovery test commands also passed.
- Populated desktop and phone screenshots for all eight operations views were reviewed. Captures remain in ignored `artifacts/operations/`; fictional database fixtures stay in ignored per-test output/artifact directories. Fixture paths are portable; actual Windows device acceptance has not been performed.

A final integration check exposed a companion teardown race: a monitoring timer could read an already-closed fixture database. Shutdown now clears monitoring immediately and returns one awaited close promise; real signed-companion tests pass after that fix. Company switch tests also verify pending file reads cannot repopulate a different company's draft. An inaccessible exact-label test locator was corrected to the actual accessible combobox role. Test harness module imports were separated from CLI entry points. No tests were disabled to obtain these results.

The original checkout remains at `ae7ab44` with its pre-existing untracked artifacts preserved. New work is isolated. No Windows updater, production deployment, live registration, real outreach, paid API/build/hosting, repository rename or permission change was performed. This is a review candidate, not evidence that all external agents or native OS desktop control are operational.
