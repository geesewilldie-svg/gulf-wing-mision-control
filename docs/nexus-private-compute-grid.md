# NEXUS Core - Private Compute Grid development increment

The private grid is one portfolio-wide subsystem of the Distributed Intelligence
Manager, alongside but separate from the public AI Horde adapter. It is not
assigned to a particular company, assistant, child profile, or product.
The existing Core graph and wallpaper contract show a single redacted
Private Compute Grid node. The AI Horde route remains fixed-synthetic-only.

## Implemented

* Explicit operator attestation of device-owner consent before test enrollment.
  No discovery or enrollment of other people's machines is automatic.
* A random node identifier and one-time 256-bit bearer secret, with only a
  secret hash stored in the local private registry. No credential is placed
  in the graph, telemetry, repository, or status payload.
* Authenticated capacity report ingestion; receive time establishes a two-minute
  freshness window. Revocation clears the report and invalidates the credential.
* Optional read-only local hardware inventory using installed NVIDIA utilities
  and the existing local Ollama API. Missing helpers or local models are reported
  as unavailable. No automatic downloads, installations or model loading.
* Non-executing placement suggestions based on exact reported model name,
  available host RAM, and the largest free memory on a **single** GPU.
  Multiple GPUs and multiple hosts are not summed into a larger memory device.
* A loopback-only authenticated HTTP test harness. There is no remote bind,
  admin endpoint, tunneling, shell execution interface, or model runner.

Owner authorization and token possession do not attest hardware, model weights,
node integrity, or confidentiality. A heartbeat is self-reported inventory,
not a guarantee that the model can run or that a worker will accept another job.
No private user prompts or jobs are transmitted by this increment.

## Local lab

Node 24+ is sufficient; no new npm dependency. Use an isolated directory under
the ignored NEXUS data root and do not commit the generated databases.

```powershell
$env:NEXUS_OPERATIONS_ENV = "test"
$env:NEXUS_TRUSTED_GRID_ENABLED = "1"
$env:GW_SYNC_DATA_DIR = Join-Path $PWD ".gulf-wing\private-grid-lab"
npm run core:private-grid -- status
npm run core:private-grid -- enroll --confirm-owner-consent
npm run core:private-grid -- serve --confirm-local-test 18791
```

Only enroll a device when its actual owner explicitly consents. The enrollment
command returns a private bearer credential once; do not share that output in
chat, logs, screenshots, command arguments or GitHub. In a second terminal,
set the same test environment and privately supply the credential using the
`NEXUS_PRIVATE_NODE_TOKEN` environment variable. An authorized local test
worker can then run:

```powershell
npm run core:private-grid -- report --confirm-owner-consent 18791
npm run core:private-grid -- status
# Example only; substitute a model actually reported by the local worker and
# requirements determined for that model:
npm run core:private-grid -- plan fixture:7b 16000 8000
# Revoke the lab device by its enrollment node ID:
# npm run core:private-grid -- revoke <actual-node-id>
Remove-Item Env:NEXUS_PRIVATE_NODE_TOKEN
```

Stop the lab with Ctrl+C and remove the explicit opt-in flag when finished.
Revocation remains available even when the private-grid flag is off or the
emergency stop is active. Production is forbidden, and nothing starts automatically.

## Verification (2026-12-17)

* All 25 combined manager/private-grid/graph regression tests passed, including
  a real authenticated loopback request, unknown-route and credential denial,
  stale/insufficient hardware, revocation, emergency stop, and multi-company
  shared graph uniqueness.
* A separate real development-host probe detected GPU inventory and installed
  local model catalog entries. Its one-time test node reported over 127.0.0.1, was accepted,
  and was then revoked (zero active reports afterward). No model was loaded
  or queried. This is not a friend/family machine or production-host validation.
* $0 additional provider charges; no accounts, installations, remote
  device enrollment, or production changes. Existing electricity/internet
  resources are not assumed to be free.

## Next release gates

Owner-approved remote worker enrollment over authenticated encrypted private
transport; worker-side capacity and time limits; trusted task isolation and
one-shot fixed public inference test; consent withdrawal; coordinator-wide
scheduling/quotas; model-specific memory and compute assessment; release
approval. Actual model-layer sharding and DeepSeek V4 Pro feasibility are
separate research and integration gates. This increment proves inventory and
placement, not a functioning remote GPU swarm.

The subsequent [encrypted private worker lab](./nexus-private-worker-transport.md)
adds bounded synthetic job dispatch. The earlier inventory-only checkpoint
above remains its prerequisite, not evidence of a real remote AI execution.
