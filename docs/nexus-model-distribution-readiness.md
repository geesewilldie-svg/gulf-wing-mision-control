# NEXUS Core - model-distribution readiness

## Verified distinction

Three different capabilities must not be confused:

1. **Independent request routing**: a model already hosted on a worker answers
   a job independently. The encrypted private worker protocol and public AI
   Horde adapter are examples. They do not combine memory.
2. **Pipeline/layer parallelism**: different partitions of a model's forward
   pass run on different compute devices, transferring activations between
   stages. A tiny CPU-only test below proves this principle across local
   independent processes, not across remote GPUs.
3. **Production-scale distributed MoE inference**: verified model architecture,
   precision and weights, interconnect, runtime, accelerator kernels, storage,
   expert routing, attention/KV cache, scheduling and fault behavior. None of
   those release gates has been validated for the enrolled NEXUS hardware.

## DeepSeek sizing snapshot, 2026-12-18

The official model card gives Pro 1.6 trillion total parameters / 49 billion
activated parameters and Flash 284 billion total / 13 billion activated.
The published mixed-precision repositories respectively list about 865 GB and
160 GB of files. The vLLM Pro recipe separately describes an approximately
960 GB checkpoint and example data-center deployments with eight accelerators.
These are different observations, not interchangeable guarantees of VRAM.
Activation count does not reduce the stored full-model parameters to 49B.

| Estimate | Pro | Flash |
|---|---:|---:|
| Total parameters | 1.6 trillion | 284 billion |
| Hypothetical raw 4-bit weights (no overhead) | 800 GB | 142 GB |
| Official repository file size | 865 GB | 160 GB |
| Planner's rough allocation base | 960 GB | 160 GB |
| Planner base + 25% illustrative headroom | 1,200 GB | 200 GB |
| Equivalent fully free 24 GiB devices, arithmetic only | 47 | 8 |

GB is decimal; GiB is binary. 25% headroom is a NEXUS planning assumption, not
an official DeepSeek requirement or a guaranteed fit estimate. Runtime format,
precision, long context, replicated tensors, cache and topology can make actual
requirements much higher. Disk size is not itself measured GPU memory usage.
Even sufficient aggregate reported VRAM is not a usable pooled memory device.
The counts do not imply consumer GPUs support the necessary kernels or can
communicate fast enough, and do not estimate electricity, broadband or hardware
costs.

Source metadata:

* DeepSeek official model card: https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro
* Official Pro files: https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro/tree/main
* Official Flash files: https://huggingface.co/deepseek-ai/DeepSeek-V4-Flash/tree/main
* vLLM Pro recipe: https://recipes.vllm.ai/deepseek-ai/DeepSeek-V4-Pro
* vLLM scaling guide: https://docs.vllm.ai/en/stable/serving/parallelism_scaling/
* llama.cpp RPC development/security warning:
  https://github.com/ggml-org/llama.cpp/blob/master/tools/rpc/README.md

vLLM supports multi-node pipeline/tensor and MoE parallelism in suitable
clusters, but the documented Pro deployments are not evidence of compatibility
with geographically dispersed household computers. llama.cpp RPC is explicitly
described by its maintainers as a proof of concept that is insecure on an open
network; do not start that backend on public or sensitive networks. No backend
has been downloaded or started. First test a small supported model on trusted
hardware before considering a full large model.

## Shared Core capacity planner

The existing private registry now exposes redacted counts of recent GPU
reports, aggregate free VRAM and largest individual GPU capacity. Stale or
revoked reports do not count. Disabled/unavailable inventory is not treated as
ready. The estimator is read-only, returns deficits and illustrative idealized
GPU counts, and **always** reports deployment and execution as unverified.
Independent job placement still requires a single worker and single suitable
GPU, rather than pooling aggregate memory.

```powershell
$env:NEXUS_OPERATIONS_ENV = "test"
$env:NEXUS_TRUSTED_GRID_ENABLED = "1"
npm run core:private-grid -- estimate deepseek-v4-pro
npm run core:private-grid -- estimate deepseek-v4-flash
npm run core:shard-lab -- --confirm-local-test
npm run test:core-intelligence
node --test scripts/operations/agent-graph.test.mjs
```

Use the isolated test data root previously configured for the private grid.
The toy test starts two short-lived local CPU child processes, using one
fixed weight partition in each. It sends the first stage's numeric activation
to the second, without a downloaded model, GPU use, arbitrary commands,
remote IPC, or external provider. Its intermediate result [4, 3, 0] and
final output [6, 4] matched the known result. This is not an LLM or actual
network sharding backend.

## Development test evidence

* 36 combined regression tests passed (32 Core + 4 graph tests).
* Two separately enrolled worker child processes independently claimed and
  completed two distinct jobs concurrently through the real TLS loopback
  coordinator. Their local model responses and hardware inventory were
  synthetic fixtures; no model was loaded or actual remote computer contacted.
* The actual toy forward pass used two local CPU processes on one host,
  demonstrating a stage boundary. It is deliberately separate from the
  encrypted model-worker API.
* No second authorized physical computer is available for this checkpoint.
  All real second-machine, GPU, bandwidth and model-backend tests remain
  pending. No installation, download, public listener, production merge,
  provider spend or deployment occurred.

Next: once an owner-authorized second machine is available, assess GPU model,
free memory, existing runtime, and authenticated private connectivity; conduct a
small existing-model inference test and measure network behavior; only then
test a compatible multi-device backend in a separate isolated experiment.

The subsequent [encrypted two-worker toy pipeline](./nexus-encrypted-toy-pipeline.md)
extends the earlier local CPU stage-boundary test through the private worker
TLS protocol. It does not change the large-model capacity assessment or
establish GPU sharding.
