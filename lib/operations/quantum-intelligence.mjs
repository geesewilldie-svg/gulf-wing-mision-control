// NEXUS Quantum Intelligence: classical, bounded decision analysis.
// Scenario probabilities are supplied assumptions, not predictions from a quantum computer.
import { OpsError, id } from "./csv.mjs";

export const quantumLimits = Object.freeze({ candidates: 12, scenarios: 16, runs: 100, feedback: 1200 });
const fail = (message, status = 400) => { throw new OpsError(status, message); };
const shape = (value, keys) => {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(k => !keys.includes(k))) fail("Unsupported Quantum Intelligence fields.");
};
const number = (value, min, max, name) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max)
    fail(name + " must be between " + min + " and " + max + ".");
  return value;
};
const key = value => id(value);
const round = n => Math.round(n * 1e6) / 1e6;
const unique = values => new Set(values).size === values.length;

// Beta-style shrinkage: a 10-trial prior anchored to the declared scenario
// probability and separately recorded, operator-attested binary outcomes.
// It is a calibration aid, not an inference of causal efficacy.
export function evaluateQuantum(input, evidence = []) {
  shape(input, ["objective", "target", "resourceLimit", "riskAversion", "candidates"]);
  const objective = key(input.objective);
  const target = number(input.target, 0, 100, "Target score");
  const resourceLimit = number(input.resourceLimit, 0, 1e6, "Resource limit");
  const riskAversion = number(input.riskAversion, 0, 1, "Risk aversion");
  if (!Array.isArray(input.candidates) || input.candidates.length < 2 ||
      input.candidates.length > quantumLimits.candidates) fail("Provide 2–12 candidate strategies.");
  const candidates = input.candidates.map(c => {
    shape(c, ["key", "costUsd", "resources", "scenarios"]);
    const strategy = key(c.key);
    const costUsd = number(c.costUsd, 0, 1e6, "Additional cost");
    const resources = number(c.resources, 0, 1e6, "Resources");
    if (!Array.isArray(c.scenarios) || !c.scenarios.length || c.scenarios.length > quantumLimits.scenarios)
      fail("Provide 1–16 scenarios per strategy.");
    const scenarios = c.scenarios.map(s => {
      shape(s, ["probability", "score"]);
      return { probability: number(s.probability, 0, 1, "Scenario probability"),
        score: number(s.score, 0, 100, "Scenario score") };
    });
    const total = scenarios.reduce((a,s)=>a+s.probability,0);
    if (Math.abs(total-1)>1e-6) fail("Scenario probabilities must sum to one for every strategy.");
    const outcomes = scenarios.filter(s=>s.probability>0).map(s=>({...s,probability:s.probability/total}));
    const expected = outcomes.reduce((a,s)=>a+s.probability*s.score,0);
    const downside = Math.min(...outcomes.map(s=>s.score));
    const variance = outcomes.reduce((a,s)=>a+s.probability*(s.score-expected)**2,0);
    const targetChance = outcomes.filter(s=>s.score>=target).reduce((a,s)=>a+s.probability,0);
    // Evidence is isolated to the same objective, strategy and target.
    const matching = evidence.filter(e=>e.objective===objective && e.strategy===strategy &&
      e.target===target && typeof e.success==="boolean");
    const calibrated = (10*targetChance+matching.filter(e=>e.success).length)/(10+matching.length);
    const reason = costUsd>0?"additional-spend-blocked":resources>resourceLimit?"resource-limit-exceeded":null;
    const utility = (1-riskAversion)*expected + riskAversion*downside;
    return {strategy, costUsd, resources, scenarios: outcomes.map(s=>({probability:s.probability,score:s.score})),
      eligible:reason===null, blockedReason:reason, expected:round(expected), downside:round(downside),
      uncertainty:round(Math.sqrt(variance)), targetChance:round(targetChance),
      calibratedTargetChance:round(calibrated), observedTrials:matching.length,
      utility:round(utility)};
  });
  if (!unique(candidates.map(c=>c.strategy))) fail("Strategy identifiers must be unique.");
  const eligible = candidates.filter(c=>c.eligible);
  const rank = (metric, direction=1) => [...eligible].sort((a,b)=>
    direction*(b[metric]-a[metric]) || a.resources-b.resources || a.strategy.localeCompare(b.strategy)).map(c=>c.strategy);
  const ranking = rank("utility");
  return {version:1, method:"classical-scenario-analysis", objective, target, resourceLimit, riskAversion,
    additionalSpendLimitUsd:0, candidates, ranking, recommendation:ranking[0]??null,
    pathways:{expectedOutcome:rank("expected"), downsideProtection:rank("downside"),
      targetConfidence:rank("calibratedTargetChance"), resourceEfficiency:rank("resources",-1)},
    outcomeStatus:"advisory-only", assumptions:"User-supplied scenario probabilities; no autonomous execution or external validation."};
}
