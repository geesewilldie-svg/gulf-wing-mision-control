# Repeatable real REA integration gate

`npm run test:rea:integration` runs four real pinned-REA scenarios under the existing desktop and phone Playwright projects: eight checks total. It requires an explicitly prepared isolated Node/package fixture. Missing paths, an incompatible test runtime, mismatched package identity/engine metadata or changed pinned protocol sources fail before REA execution. A missing fixture is an error for this gate, not a passing run with skipped coverage.

The runner requires absolute `NEXUS_REA_TEST_NODE` and `NEXUS_REA_TEST_PACKAGE` paths. The package must be the existing locked, scripts-disabled `rea-agents` staging output, and the Node executable must satisfy `scripts/rea-target.mjs`. Prepare and verify these developer-controlled fixtures separately; the runner never downloads, installs, upgrades system Node, runs REA setup or registers agents. These environment variables are test configuration, not application API inputs or a general executable/target permission.

The runner verifies the configured binary's reported version and package/protocol source identity; it does not independently authenticate the Node binary. Verify its official archive checksum before executing a new fixture. It then uses the project's installed Playwright CLI and fixed test selection, saving a unique private JSON report under `artifacts/rea-integration/`. Passing requires exactly eight expected results with zero failed, skipped or flaky results. Test failures, timeouts, malformed reports and changed project/test counts fail the gate. If the two-project configuration changes, review the expected count explicitly.

The protocol scenario exercises the actual pinned REA process with initialize/catalog and clean shutdown only. The browser scenario opens a fresh temporary headless Chromium profile and random loopback page/endpoint, performs one restricted inspection, matches fixture evidence, closes the process/browser and verifies the endpoint is no longer listening. No personal browser profile/account, external website, model inference or application-wide default change is used. The existing Linux browser fixture explicitly uses its test no-sandbox option; it does not establish native Windows isolation/readiness.

## Verified isolated run, November 28, 2026

The official Linux x64 Node v24.22.1 archive matched published SHA-256 `6c172a9ab6718f7b801fb5a7bd486af2ee5e32758086a04b84fcce2aa77095e6`. The existing Nexus staging command, run under that isolated binary, accepted pinned REA 6.10.1 with all 175 locked packages and lifecycle scripts disabled. Its archive integrity and checked protocol source hashes retain their existing pinned contracts. The host's system Node remained v24.19.0.

All four real process/browser checks passed, then the strict integration runner repeated all four with no skips/flaky outcomes. The missing-fixture gate was separately verified to reject without installation or test startup. These results establish the pinned package against this owned Linux test fixture, not the owner's Windows Node version/package/browser state, arbitrary-site inspection or general computer control. Future runs still need current fixture verification.

The larger REA regression suite can use the same fixture variables with the normal project test command. It includes prerequisite/unsupported-host guards, conversation dispatch, evidence mismatch, cancellation/cleanup, saved receipt preservation, export and shared interface spacing. The production application continues to use its own host runtime and setup checks; this gate supplies no compatibility bypass.

The full related suite then passed all 64 desktop/phone checks with zero skips using the compatible fixture. The isolated integration gate's four real checks are a subset of this coverage, not four additional unique tests.

Offline snapshot acceptance extension: the strict runner now additionally selects the real sanitized-source snapshot inspection in both projects. It requires exactly six clean results (catalog, fixed owned browser and offline snapshot for desktop/mobile), with zero skips/flaky results. The snapshot process uses disposable work/home/temp paths. Earlier four-result records remain historical evidence of the narrower gate.

Controller handoff extension: the strict runner now covers an authenticated controller request returning evidence and saving a receipt with the real pinned REA process and disposable Chromium. It uses fixture HTML in place of public network retrieval. The expectation is eight clean results across the two projects. This verifies the isolated test host, not the operator’s installed runtime.

## Windows acceptance handoff

Use a fresh PowerShell session, a compatible trusted Node installation, and a new worktree. Do not reuse the running Nexus application's data or browser profile. From the existing Nexus Git checkout:

```powershell
git fetch origin codex/nexus-rea-controller-handoff
if ($LASTEXITCODE -ne 0) { throw "Fetch failed" }
$review = git rev-parse FETCH_HEAD
$work = Join-Path $env:TEMP ("nexus-rea-review-" + [guid]::NewGuid().ToString("N"))
git worktree add --detach $work $review
if ($LASTEXITCODE -ne 0) { throw "Worktree setup failed" }
Set-Location $work
git rev-parse HEAD

$stage = Join-Path $work ".rea-test-fixture"
New-Item -ItemType Directory -Path $stage | Out-Null
Copy-Item scripts/rea-runtime/package.json,scripts/rea-runtime/package-lock.json $stage
$env:NEXUS_REA_TEST_NODE = (Get-Command node.exe -ErrorAction Stop).Source
$env:NEXUS_REA_TEST_PACKAGE = Join-Path $stage "node_modules/rea-agents"
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $stage "browsers"
Remove-Item Env:PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH -ErrorAction SilentlyContinue
Remove-Item Env:GW_SYNC_TEST_ROOT -ErrorAction SilentlyContinue

npm.cmd ci --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw "Nexus dependencies failed" }
npm.cmd ci --prefix $stage --ignore-scripts --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw "Pinned REA staging failed" }
npx.cmd playwright install chromium
if ($LASTEXITCODE -ne 0) { throw "Test Chromium staging failed" }

npm.cmd run test:rea:integration -- --preflight
if ($LASTEXITCODE -ne 0) { throw "REA fixture preflight failed" }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw "Nexus build failed" }
npm.cmd run typecheck
if ($LASTEXITCODE -ne 0) { throw "Nexus type check failed" }
npm.cmd run test:rea:integration
if ($LASTEXITCODE -ne 0) { throw "Windows REA acceptance failed" }
```

The preflight checks runtime compatibility, the pinned package and protocol hashes, and the test browser executable before starting REA or Chromium. Passing it is not Windows acceptance. The full gate uses loopback only. If it reports a port collision, leave the existing app alone and rerun from an isolated Windows environment with port 3000 free. Report the commit, Windows/Node versions and the eight passes (or exact failure) in draft PR #16. Do not upload raw artifacts or merge or deploy as part of this check.
