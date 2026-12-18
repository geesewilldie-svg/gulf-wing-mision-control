# NEXUS private worker - first-device readiness checkpoint

Scope: full NEXUS AI shared Core. The worker-only portable package is an
isolated test/staging deliverable, not a production release. No installation
or paid provider is required if a participant already has Node 24+ available.

## Acceptance gates

| Gate | Evidence / result |
|---|---|
| Portable package only includes worker client, protocol, fixed toy weights, local read-only probes and instructions | Verified exact allowlist and SHA-256 file manifest; no coordinator, database, model files, certificates, tokens, machine inventory or private records |
| Clean-folder execution | Passed on the development host after moving test extraction into the authorized workspace (the managed Windows sandbox denied module realpath on temporary-directory ancestors) |
| Owner control | Explicit doctor, heartbeat, job and toy-stage consent/opt-ins, one-shot execution, no installer or service |
| Credential and certificate safety | Private IP validation; exact certificate IP SAN, validity, separately confirmed fingerprint, TLS trust/pin; wrong or absent fingerprint rejected before heartbeat |
| Coordinator preflight | Offline check of assigned private interface, certificate IP/validity, matching private key, and opted-in test/staging state; listener refuses a failed preflight |
| No arbitrary jobs | Fixed arithmetic inference and fixed CPU pipeline only; already-loaded model required for real model inference, clear memory guard and bounded requests |
| Actual packaged worker integration | Two separate enrolled packaged worker invocations on one machine, actual local capacity probes and real TLS heartbeat, real ordered CPU toy stages A/B; accepted final result, test nodes revoked, server closed |
| Combined regression | 42 Core and 4 graph tests passed (46 total) |
| True external-device connectivity | Pending - no second authorized physical computer available |
| Actual remote GPU inference, LLM sharding, provider capacity | Pending - the CPU toy lab neither executes nor hosts DeepSeek; no GPU model loaded |

The worker package is ready for the **first controlled owner-authorized
second-device validation**, not broad deployment. File hashes detect accidental
corruption but are not an independently signed release. The coordinator is
still default-disabled, test/staging only, with no production merge or deploy.

The generated ZIP was extracted into a fresh authorized workspace folder;
verification and the read-only doctor succeeded. Archive: 12,697 bytes,
SHA-256 `9b737439390db74550df0508a7e251d3ec7c3aff530bd26f7c73a50ca8c527b0`.
The extracted doctor found a reachable local Ollama runtime but no already
loaded model, so no real LLM inference was initiated.

## First consenting device checklist - do not enroll automatically

1. Confirm actual device-owner consent, existing Node 24+, acceptable usage
   window, private connectivity, and whether GPU/local runtime is already
   present. The owner can decline; no install or model pull is authorized.
2. Provide the portable worker package and let the owner run the local doctor.
   Review only the hardware details they choose to share; the worker sends
   no remote report during doctor.
3. Agree on the actual private coordinator address and existing private
   network (no public bind/tunnel/firewall changes). Generate a dedicated
   private lab certificate matching that address. Give the owner the public
   certificate and independently confirm its fingerprint; issue one revocable
   token privately after consent. No server private key is distributed.
4. Run `npm run core:private-worker -- preflight PRIVATE_IP --confirm-local-check`
   with the existing certificate/key paths and test flags. Start the isolated
   explicit-interface TLS coordinator only after successful preflight and approval.
   Ask the owner to perform the one-shot heartbeat. Verify accepted registration,
   capacity freshness, redacted global status, and elapsed round-trip time.
   Round-trip time is not a throughput benchmark.
5. With two real physical devices present and their owners opting in, run
   the fixed CPU pipeline. Next, if enough memory and an owner-approved
   already-loaded model exist, run one separate fixed arithmetic inference;
   do not download or load models simply to force a test.
6. Revoke the test credentials, verify denied reentry, close the coordinator,
   and document results. A real supported-model multi-GPU backend and network
   capacity measurements are subsequent engineering gates.

## Reproduce

```powershell
npm run test:core-intelligence
node --test scripts/operations/agent-graph.test.mjs
npm run core:worker-bundle -- NEW_DIRECTORY --confirm-build
```

Run the package's root README procedure from its extracted folder. The generated
bundle requires no npm dependencies and does not include a private key. A
separate manually authorized participant and actual physical device are still
needed. Existing local network/electricity resources are not assumed free;
this checkpoint incurs no added provider charges.
