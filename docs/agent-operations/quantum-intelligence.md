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

## Release gates

Local fixture tests exercise calculations, policy, records, calibration, company isolation, and shared graph rendering geometry. The dedicated controller form is implemented. The isolated CI workflow runs a pinned-framework build, type check and desktop/mobile browser regression tests. Real laptop installation/model-quality verification and actual quantum/distributed computing adapters remain separate future work. No merge to main or production deployment is authorized by this development change.
