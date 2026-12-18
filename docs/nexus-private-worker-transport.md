# NEXUS Core - encrypted private worker lab

This increment adds one shared, opt-in private synthetic dispatch path to the
Distributed Intelligence Manager. It uses the existing owner-authorized node
registry and the single portfolio-wide graph node. AI Horde is unchanged.
No ordinary assistant routing, private prompts, child records, secrets or
company data are accepted by the job protocol.

## What is implemented

* HTTPS worker-initiated heartbeat, claim, and outcome endpoints. The client
  validates TLS certificate trust, the exact IP subject alternative name, and
  the presented certificate's SHA-256 fingerprint, before use. No automatic
  redirects, public addresses, DNS hostnames, wildcard binds, port forwarding,
  public tunnels, or firewall changes.
* Loopback is the default. An explicitly confirmed private IPv4 interface in
  RFC1918 space or 100.64.0.0/10 is also supported in code. A certificate
  must match that interface IP. Private addressing is not identity proof or
  permission: use only an owner-approved authenticated private network and
  never expose this lab through forwarding or public tunneling. A real remote
  worker has not yet been enrolled.
* The operator queues only `arithmetic-v1`, and the worker explicitly approves
  one model already installed **and currently loaded** locally. The worker
  rechecks RAM/GPU availability before the fixed inference request; the
  minimum free system RAM is 2,048 MiB. No downloads, model pulls, or shell
  commands from the coordinator. Resource checks are estimates, not guarantees.
  Only the fixed integer arithmetic prompt can be sent to local Ollama.
* Only an authenticated fresh report that meets the individual GPU and RAM
  thresholds can claim the matching job. Three submissions per UTC day,
  120-second queue expiry, 45-second one-time worker-bound lease, one active
  lease per worker, no automatic retry or paid fallback. Revocation invalidates
  credentials and leased jobs. A started computation cannot be recalled by
  the coordinator; it can expire or be refused at result submission.
* The worker posts only pass/fail/refused, not the raw local model response.
  Outcomes are self-reported, not cryptographic proof of model weights or
  correct execution. The graph sees redacted counts only.

## Test procedure

Prerequisites: Node 24+ and, for generating ephemeral test certificates, an
existing OpenSSL executable. No npm dependency or additional paid provider.
The automated test can find OpenSSL on PATH, the standard Git for Windows
installation, or the explicit `NEXUS_TEST_OPENSSL` environment variable.

```powershell
npm run test:core-intelligence
node --test scripts/operations/agent-graph.test.mjs
```

For an isolated **loopback** lab only, generate an ephemeral server certificate
and key in a private ignored directory. The leaf certificate needs an IP SAN of
127.0.0.1. Do not import it into the system trust store; the worker trusts only
the supplied PEM. Do not commit or share the private key or node token.
For example, if OpenSSL is already available:

```powershell
$env:NEXUS_OPERATIONS_ENV = "test"
$env:NEXUS_TRUSTED_GRID_ENABLED = "1"
$env:NEXUS_PRIVATE_JOBS_ENABLED = "1"
$env:GW_SYNC_DATA_DIR = Join-Path $PWD ".gulf-wing\private-worker-lab"
New-Item -ItemType Directory -Force $env:GW_SYNC_DATA_DIR | Out-Null
$env:NEXUS_GRID_CERT_FILE = Join-Path $env:GW_SYNC_DATA_DIR "lab-cert.pem"
$env:NEXUS_GRID_KEY_FILE = Join-Path $env:GW_SYNC_DATA_DIR "lab-key.pem"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=127.0.0.1" -addext "subjectAltName=IP:127.0.0.1" -keyout $env:NEXUS_GRID_KEY_FILE -out $env:NEXUS_GRID_CERT_FILE
npm run core:private-grid -- enroll --confirm-owner-consent
npm run core:private-worker -- serve 127.0.0.1 18792 --confirm-encrypted-lab
```

Enrollment prints a one-time secret; privately supply the token to the
owner's worker environment as `NEXUS_PRIVATE_NODE_TOKEN`. A second
terminal with the same test data root, opt-ins and certificate path can
queue a fixed job with the actual owner-approved, already-loaded model label
and appropriate available memory requirements, then run a single worker attempt:

```powershell
# Replace fixture:7b with an actually approved, already-loaded local model.
# Example only; determine the required GPU/RAM thresholds for the actual model.
npm run core:private-worker -- queue fixture:7b 4096 4096 --confirm-synthetic
npm run core:private-worker -- once 127.0.0.1 18792 fixture:7b --confirm-owner-consent
npm run core:private-grid -- status
```

After a test, stop the listener, revoke the enrollment by its node ID and
remove the private token and feature opt-ins from the terminals. Keep keys
private; delete ephemeral lab credentials manually. Production is disabled.
Do not start a remote listener, distribute credentials, or run a participant's
hardware without its owner's separate explicit consent.

## Evidence - 2026-12-18

* 31 combined regression tests passed. A real HTTPS loopback connection
  rejected an unrelated certificate, accepted an authenticated worker heartbeat,
  issued a one-time lease, accepted a worker result and rejected access after
  revocation. The inference adapter in that end-to-end test was simulated;
  the TLS connection and registry/lease transitions were real.
* A separate read-only runtime check found no loaded local model. It also
  reported free RAM below the configured safety floor, so no actual model
  inference was initiated by this increment.
* No external worker, production deployment, software installation, model pull,
  account charge, or credential disclosure occurred.

Next gates: consenting second-machine private-network test, owner-controlled
worker shutdown/pressure limits, authentic actual-model inference on sufficiently
resourced hardware, and broader privacy and threat-model review before any
general-purpose workload. A successful result here is not model sharding,
distributed VRAM aggregation, or proof that DeepSeek V4 Pro is available.

See [model-distribution readiness](./nexus-model-distribution-readiness.md)
for the two-process independent dispatch regression, the local CPU-only
layer-partition proof, and the non-executing memory-capacity planner.
