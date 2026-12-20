# NEXUS Quantum Intelligence — development integration

This is a bounded **classical, quantum-inspired** decision-support capability, not quantum hardware, quantum advantage, a new model provider, AGI, or autonomous execution. $0 incremental software cost: no packages, external network requests, new GPU or model downloads, paid APIs, or worker leases. Optional AI assistance uses the already configured local Ollama model. Existing provider and company permissions are unchanged.

## Implementation

- `lib/operations/quantum-intelligence.mjs`: exact discrete scenario simulation for 2–12 candidates, up to 16 outcomes each. All scenario probabilities must sum to one. Score units are normalized 0–100; use the same metric across strategies. Options with positive incremental USD cost or over the operator's resource limit are excluded.
- Independent logical pathways rank expected score, worst-case protection, calibrated target attainment, and resource consumption. Recommended option maximizes `(1-riskAversion)*expected + riskAversion*worstCase`; ties favor fewer resources then stable strategy ID. Rankings are advisory. Probabilities are assumptions supplied by the controller or proposed by the local model and explicitly reviewed, not independently verified forecasts. No action is dispatched.
- Outcomes are registered only by an attesting controller with an opaque evidence identifier. Evidence is tenant scoped, deduplicated, and matched by objective, strategy and target. Calibrated target probability uses a ten-trial prior anchored to the supplied probability plus actual successes. This calibration is a separate confidence pathway; no automatic weight changes or claims of independently verified evidence.
- Integration with existing authenticated same-origin controller POST `/api/sync/operations` and GET snapshot. Commands obey the company research permission, zero budget, and global/company pause. Records are bounded at 100 runs and 1200 feedback entries per tenant; when full the engine rejects new records rather than silently deleting evidence.
- Core/Galaxy/Graph/wallpaper use their existing graph. Quantum Intelligence appears as an available compiled capability with five connected pathways, not registered or running agents. No scenario inputs, evidence or scores enter the graph. The global emergency stop marks pathways paused.

## Run tests and demonstration

```sh
node --test scripts/operations/quantum-intelligence.test.mjs
node scripts/operations/quantum-demo.mjs
npm run test:operations
```

Example authenticated controller command body (existing pairing, origin, and controller checks apply):

```json
{"op":"quantum.evaluate","tenant":"gulf-wing-cohosting","input":{"objective":"crew-scheduling","target":70,"resourceLimit":4,"riskAversion":0.4,"candidates":[{"key":"stable","costUsd":0,"resources":2,"scenarios":[{"probability":0.5,"score":72},{"probability":0.5,"score":84}]},{"key":"volatile","costUsd":0,"resources":3,"scenarios":[{"probability":0.5,"score":40},{"probability":0.5,"score":100}]}]}}
```

The existing response snapshot includes `quantumIntelligence.recentRuns`; feedback requires the returned run ID, eligible strategy, actual score in the same units, an opaque evidence reference, and `operatorVerified:true`:

```json
{"op":"quantum.feedback","tenant":"gulf-wing-cohosting","runId":"<returned-run-id>","strategy":"stable","actualScore":78,"evidenceRef":"local-verified-record-001","operatorVerified":true}
```

## Mission Control control panel

Pair a Controller device, open Nexus → Sales & Agents → Quantum Intelligence, choose a company, and enter consistent score/resource units. The fictional example is not saved until Evaluate strategies is selected. The panel shows each strategy's expected score, downside, risk, uncertainty, target probability, calibrated probability and resource/cost constraints. Choose from the latest five saved evaluations; record actual results only after checking the evidence through the existing controller command. The evidence reference is retained privately; the recent snapshot returns only an outcome summary. The shared Core/Galaxy/Graph capability stays separate from private decision records.

## Local NEXUS AI strategy proposals

Expand **Generate strategies with NEXUS AI**, enter the objective ID, target, resource limit, risk aversion, decision goal, score measure and resource unit, and select **Generate local AI draft**. Only those typed fields are supplied to the existing local agent router. The call shares the existing single inference slot, 4096-token context, 768-token planning output limit, completion metadata gate and request-abort handling. It neither downloads a model nor uses an external provider, retry or cloud fallback. Existing owner planning policy, company policy and global emergency stop apply before generation and again before saving; policy changes (including stop/release during inference) invalidate the result.

The local model proposes 2–4 distinct strategies with 1–3 assumed outcome scenarios and short notes. A strict JSON parser plus the existing deterministic evaluator rejects malformed/incomplete results or extra execution fields. The controller receives an unreviewed draft, not an evaluated or executed decision. Review or correct every estimate and explicitly attest before evaluation. Changes invalidate the review checkbox; a draft is company-scoped, valid for 24 hours, and consumed only once by a reviewed evaluation. Up to 50 drafts are retained per company; the latest 3 available drafts can be resumed. The saved evaluation records application-observed requested/reported model IDs, measurement units, review and whether the submitted inputs differ. The IDs are not independent authentication of model identity. Calibration never combines AI-reviewed and manual outcomes or estimates with different scoring measures. No model-generated action is dispatched and no private scenario records enter the graph.

If the local host is busy, unavailable, produces incomplete output or lacks a configured model, manually enter strategies instead. Synthetic tests use mock provider responses and a dedicated CI loopback fixture, not a real model inference.

## Agent coordination and independent specialist jobs

After saving an evaluation (manual or reviewed local AI), open **Agent coordination → Request specialist review**. The existing operations registry includes a Quantum Review Coordinator, supervised by default. It creates/reuses three bounded named logical sub-agents on request:

- **Outcome & Evidence Analyst:** ranks expected and calibrated target estimates; flags fewer than five matching attested outcomes as an evidence gap.
- **Risk & Assumptions Challenger:** compares worst cases, sweeps risk aversion through 0, 0.25, 0.5, 0.75 and 1, and recomputes target attainment after subtracting 10 normalized score points from each scenario. These are sensitivity checks, not forecasts.
- **Zero-Cost Resource Auditor:** ranks eligible resource usage, shows remaining capacity, and preserves all cost/resource exclusions.

Each receives one ordinary, company-scoped, exact-payload research job. Supervised/approval-required modes require separate operator approval for each job; autonomous mode permits these specific internal calculations without separate approval. Start the existing `npm run operations:worker` on the authorized host to execute queued work, then refresh. The controller request itself never processes jobs. These are different deterministic assessment functions using the same saved inputs, **not three separately inferred AI answers**. No model, network, account, outreach or strategy execution is invoked.

The assignment is bound to the saved evaluation digest, company policy revision, emergency-stop audit sequence and fixed specialist identities. Arbitrary job/scheduler routing is rejected; one review per evaluation is idempotent, and pending work expires after 24 hours (individual approvals retain the existing 30-minute expiry). A policy change, stop/release, missing permission or denial prevents a misleading combined result. If incomplete, evaluate a fresh decision before requesting another review. On the final successful job the worker atomically records the combined advisory report, retaining each role's preferred strategy and cautions; no voting override of the original risk-adjusted recommendation and no automated execution. Reviews are bounded by the existing 100-run retention limit.

The API command is `{"op":"quantum.coordinate","tenant":"gulf-wing-cohosting","runId":"<saved run ID>"}`. The controller-only snapshot shows review state and the exact approval identifiers; existing approval endpoint semantics remain unchanged. Core/Galaxy/Graph and wallpaper export show the registered coordinator, available or instantiated specialists, actual jobs and inherited pause status. Private evaluations, findings, and evidence do not enter the shared graph.

## Adaptive goal planning and durable Foundation tasks

After all three specialist jobs complete, **Adaptive goal planning** compares the immutable evaluation with current operator-attested outcome evidence. It uses the existing objective, strategy, target and measurement boundary; no unrelated company's outcomes or private evidence-reference IDs enter this view. The original risk-adjusted recommendation remains intact. If new matching evidence changes the calibrated-confidence leader relative to the baseline, the alternate becomes the next **validation focus**, not an automatically executed decision. If the baseline has a recorded target miss, the report flags it. Paid and over-resource approaches remain excluded.

An explicit workspace selection lets a Controller save this checkpoint as a genuine durable Foundation task, mode `quantum`. Workspace scopes are not company accounts; choose an appropriate private scope. This extends the existing tasks table without a schema migration. Same workspace + evaluation/evidence/policy checkpoint yields the same task ID (idempotent). A new checkpoint creates a distinct artifact and preserves the older plan.

Open **Foundation → Durable work**, review the task and queue it. The existing coordinator claims the task, recomputes the deterministic advisory report and commits it through the ordinary Foundation revision and read-back gate. This mode requires no provider, model, live account, worker consent or external action. It is not accepted via generic task creation or steering. The task binding contains only IDs, environment, owner-policy revision and checkpoint hashes; the artifact excludes evidence reference IDs and is excluded from generic saved-work prompt retrieval. It remains visible to authorized Controllers in Foundation.

The checkpoint binds the exact evaluation/report digest, matching evidence, company revision, global stop sequence, environment and pinned owner planning revision. Changed evidence, policy, pause/release or environment prevents a queued stale task from completing; save a fresh task from the updated Quantum view instead. Foundation cancellation and owner policy checks still apply. The Operations read transaction is held during the Foundation artifact commit, preventing concurrent evidence/policy changes to that snapshot. No write is made to the original evaluation or specialist report. New outcomes trigger a recomputed preview on refresh, not an unattended new task or real-world action.

API: `{"op":"quantum.goal.task","tenant":"gulf-wing-cohosting","runId":"<saved run ID>","scope":"Co-hosting","checkpoint":"<current view checkpoint>"}`. The same-origin Controller-only route returns the Foundation task identifier. The generic Foundation task queue handles execution. On a future downgrade pause/cancel unresolved quantum tasks before rolling back code; older coordinators do not recognize this mode. The data schema is unchanged.

## Release gates

Local fixture tests exercise calculations, policy, records, calibration, company isolation, and shared graph rendering geometry. The dedicated controller form is implemented. The isolated CI workflow runs a pinned-framework build, type check and desktop/mobile browser regression tests. Real laptop installation/model-quality verification and actual quantum/distributed computing adapters remain separate future work. No merge to main or production deployment is authorized by this development change.

## Business intelligence evidence integration

Performance Analyst and Campaign Manager expose Quantum historical benchmark pairs for identical company, campaign, channel and account with adjacent, equal-length completed periods. Manager comparisons must fit its exact plan window. The graph links the compiled business capability to both agents; it does not represent new active workers. All figures are Controller-attested, not independently audited. No cross-cohort summation or live account access is performed.

In Mission Control → Sales & Agents → Quantum Intelligence, open Business intelligence benchmarks, choose a cohort and available outcome measure, enter the resource unit (and positive lead target for lead-volume scoring), and load benchmarks. Conversion is a percentage; attributed contribution margin uses reported revenue less reported spend and direct costs, and is clamped to 0–100 for the normalized score (raw margin remains visible). Unknown data stays unknown. Historical benchmarks and prospective scenarios are separate. Enter future scenario probabilities, costs and resources and explicitly review before evaluation. No recommendation authorizes a real action or spending. Calibration is isolated by cohort, measure, benchmark and resource unit. Corrections invalidate preview checkpoints, pending specialist reviews and adaptive planning from corrected evidence. Saved historical runs remain as records.

Tests: `scripts/operations/quantum-business.test.mjs`, `tests/quantum-business.spec.ts` (synthetic evidence only). No paid provider, external message, advertising action, database migration or deployment is required.
