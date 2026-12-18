# NEXUS Core - encrypted two-worker toy pipeline

This is a separate, opt-in **fixed CPU-only experiment**, not a GPU or LLM
sharding backend. It extends the shared Private Compute Grid's existing
authenticated HTTPS protocol. It coordinates different weight partitions of
one small deterministic forward pass, rather than two unrelated inference
requests. No new service, cloud provider, dependency, or agent instance.

## Implemented protocol

1. Explicitly enable the trusted grid, synthetic jobs, and the separate
   `NEXUS_PRIVATE_PIPELINE_ENABLED=1` flag in test/staging. Production is denied.
   The local operator queues one fixed pipeline case after confirmation.
2. An enrolled, owner-authorized worker approves only stage **A**, sends a
   fresh inventory heartbeat, claims a 30-second or shorter lease, checks the
   512 MiB free-RAM floor again, and actually computes the fixed first layer.
3. The coordinator validates the known expected activation `[4,3,0]` and
   briefly stores that fixed numeric vector. Stage B cannot claim before
   this succeeds. Incorrect or refused outcomes terminate the run.
4. A different enrolled credential explicitly approves stage **B**, reports
   fresh capacity, claims the stage, receives the actual validated activation,
   and computes the second weight partition. The expected output is `[6,4]`.
   The coordinator clears the intermediate on terminal completion.

The two worker implementations use the separate fixed weight partitions in
`lib/core/toy-pipeline-stage-a.mjs` and `toy-pipeline-stage-b.mjs`. They
only accept the known numeric input, do not invoke Ollama, and cannot run
arbitrary model code, tensors, shell commands, user prompts, documents or GPU
work. A completed result is not cryptographic proof of a genuine calculation:
an enrolled worker could report the known vector. Different credentials are
not proof of different physical hosts.

The lab allows at most one pipeline run per UTC day, a 120-second overall
deadline and one active lease per enrolled node across both toy pipelines and
independent synthetic generation jobs. No retries, paid fallback or automatic
model load. Revocation cancels a nonterminal pipeline involving that worker,
including a completed first stage awaiting stage B. Expiry and failure clear
the intermediate when state is updated; the only possible intermediate is
the fixed public toy activation. The emergency stop blocks subsequent claims
and results; it does not remotely interrupt code already executing. The graph
and status expose aggregate state only, no node credentials or activation.

## Isolated test execution

Use the same private data root, pinned server certificate, node-token handling
and private-interface constraints in
[encrypted private worker lab](./nexus-private-worker-transport.md). Do not
open network ports, install software, distribute credentials or enroll
someone else's device without its actual owner's explicit permission.

For a loopback test after completing the prior lab setup:

```powershell
$env:NEXUS_PRIVATE_PIPELINE_ENABLED = "1"
npm run core:private-worker -- pipeline-queue --confirm-toy-pipeline
```

Run the existing encrypted coordinator in its opt-in test environment. In
the first owner-approved worker's separate environment, use its securely
transferred `NEXUS_PRIVATE_NODE_TOKEN`, certificate path, three opt-in flags
and test/staging environment:

```powershell
npm run core:private-worker -- pipeline-once 127.0.0.1 18792 A --confirm-owner-consent
```

After stage A is accepted, use a **different enrolled worker token** with the
same pinned certificate and explicit opt-ins:

```powershell
npm run core:private-worker -- pipeline-once 127.0.0.1 18792 B --confirm-owner-consent
npm run core:private-grid -- status
```

In a real cross-device test substitute only the coordinator's authorized private
IP and matching certificate. Never use public addressing or forward ports.
Remove tokens and opt-ins, revoke test nodes and close the listener when done.
The automatic regressions use ephemeral certificates and loopback only:

```powershell
npm run test:core-intelligence
node --test scripts/operations/agent-graph.test.mjs
```

## Evidence (2026-12-18)

* 41 combined tests passed (37 Core and 4 graph regressions).
* Actual first-layer and second-layer arithmetic executed in distinct Node
  worker processes, enrolled with distinct test tokens, over real pinned TLS
  loopback. Stage B initially had no job, the first worker could not claim
  stage B after completing A, and the second worker's real arithmetic result
  passed. Inventory reports were synthetic CPU-only fixtures, not actual
  GPU hardware reports. Both credentials were revoked and the server closed.
* Verified explicit opt-in, daily limit, incorrect activation refusal, lease
  expiry, replay denial, revoked node denial, low-memory refusal, emergency
  stop, and prevention of overlapping independent inference and pipeline jobs
  on one credential.
* One physical host only. No remote or GPU use, LLM model loading, installations,
  downloaded weights, provider fees, production merge or deployment.

Next gates: consenting second physical worker, verified private connectivity,
test the same small pipeline across the two actual devices, actual-model GPU
inference with an already-loaded compatible model, bandwidth/latency
measurement, and separate isolated validation of a supported real sharding
backend. The toy protocol is not a DeepSeek V4 Pro deployment path.

See [first-device readiness](./nexus-private-worker-readiness-checkpoint.md)
for the verified worker-only distributable and controlled onboarding checklist.
