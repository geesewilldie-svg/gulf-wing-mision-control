# NEXUS Private Compute Worker - portable test package

This is a **test/staging-only, owner-controlled, one-shot worker** for the full
NEXUS AI private compute grid. It is not a production install or a distributed
LLM runtime. It contains no NEXUS server, database, credentials, model weights,
personal records or business records. It requires an existing Node.js 24+
runtime and no npm installation. If Node is not already available, wait for
approval before installing anything.

## 1. Local check - no connection to NEXUS

Extract the package to a new folder. From that folder, run:

```
node scripts/core/portable-worker.mjs verify
node scripts/core/portable-worker.mjs doctor --confirm-local-check
```

The manifest verifies included files against SHA-256 hashes for accidental
corruption. It is not signed; use a package obtained from the trusted NEXUS
owner. The doctor checks local CPU/RAM, optional installed NVIDIA utility,
and existing Ollama catalog and loaded-model status on loopback. It doesn't
download or load any model, run a job, or contact another computer. AMD/other
accelerator memory is not yet discovered by this probe. A missing report does
not mean no accelerator physically exists.

The output is an estimate of local capability, not permission or proof of
GPU inference. The optional `--show-models` displays eligible loaded model
labels to the local owner only. Do not publish or forward the output by default.

## 2. Owner approval and certificate check

Before enrolling, agree on a test device, a private network, the specific
test task, and when the owner can stop. The coordinator operator will supply:

* Its exact approved private IPv4 address and port (not a public IP).
* Its **public** server certificate PEM matching that IP.
* The SHA-256 certificate fingerprint through a separate trusted channel.
* A unique revocable, one-time-issued node token through a private channel.

Never receive or distribute the server private key. The package contains no
certificates or tokens. Never paste a node token into chat, screenshots,
command arguments, email, GitHub or public messages. Protect the owner-only
working terminal and stop if the independently confirmed fingerprint differs.
Only use the package with the device owner's explicit approval.

```
node scripts/core/portable-worker.mjs cert-check PRIVATE_IP CERT_FILE
```

This local check prints the certificate fingerprint, matching IP and expiry
without connecting. Compare the fingerprint independently. The coordinator
must already be reachable on an authenticated private network; no automatic
VPN setup, firewall rule, tunnel, public bind, discovery scan, or system trust
store change is performed.

## 3. Optional encrypted connection test

Set the following **process-local environment variables** privately, using the
host's existing terminal. Substitute the exact owner-approved values.
For example, in PowerShell:

```powershell
$env:NEXUS_OPERATIONS_ENV = "test"
$env:NEXUS_TRUSTED_GRID_ENABLED = "1"
$env:NEXUS_GRID_CERT_FILE = "C:\path\to\coordinator-cert.pem"
$env:NEXUS_GRID_EXPECTED_FINGERPRINT = "AA:BB:... independently verified full SHA-256 fingerprint"
# Privately load NEXUS_PRIVATE_NODE_TOKEN into the process environment.
# Do not save it in this package or in shell history.
node scripts/core/portable-worker.mjs heartbeat PRIVATE_IP PORT --confirm-owner-consent
```

The heartbeat sends CPU thread count, total/free system RAM, GPU memory
counts/amounts, and **installed local model labels** to the enrolled NEXUS
coordinator. It does not send hostname, hardware serials, MAC addresses,
files, personal information or assistant history. The token is used only
over verified TLS. This is a one-shot connection check, not a bandwidth test
or daemon, and the coordinator report expires after two minutes. The owner
can stop by closing the process and request immediate credential revocation.

## 4. Optional fixed test tasks - separate opt-in

Do not enable these until the coordinator operator and device owner agree.
After the coordinator queues the fixed test case:

```powershell
$env:NEXUS_PRIVATE_JOBS_ENABLED = "1"
# For the tiny CPU layer test only:
$env:NEXUS_PRIVATE_PIPELINE_ENABLED = "1"
node scripts/core/portable-worker.mjs pipeline-once PRIVATE_IP PORT A --confirm-owner-consent
# A different enrolled owner-approved worker runs stage B, not this token.
```

A distinct owner-approved token is required for each stage. The toy task is
fixed CPU arithmetic using small local weight partitions; it is not an LLM
or GPU sharding test. For an independently hosted, **already loaded** local
Ollama model, a separate fixed arithmetic test can be requested:

```
node scripts/core/portable-worker.mjs once PRIVATE_IP PORT LOADED_MODEL --confirm-owner-consent
```

This does not pull models, supply private prompts, permit shell commands,
or send raw output. It checks the reported memory and loaded-model status
before inference, applies a timeout/output bound, and never retries
automatically or falls back to a paid provider. Existing compute and electric
use still have a cost to the owner; the owner may decline or stop.

## Stop and remove

No background service, installer, scheduled task or auto-start is included.
Close or interrupt the one-shot process, request token revocation, and clear
the temporary environment values when finished. Keep the server private key
and any credentials outside this package. Do not use the test worker for
production, arbitrary workloads, private family or business conversations.
