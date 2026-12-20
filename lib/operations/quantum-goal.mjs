// Classical adaptive review: deterministic local planning over a reviewed evaluation.
import { financeEvidenceCurrent } from "./quantum-finance.mjs";
import { executiveEvidenceCurrent } from "./quantum-executive.mjs";
import { businessEvidenceCurrent } from "./quantum-business.mjs";
import { OpsError, hash, id } from "./csv.mjs";
import { evaluateQuantum } from "./quantum-intelligence.mjs";
import { effectiveAgent } from "./subagents.mjs";
import { quantumCoordinator } from "./quantum-coordination.mjs";
const fail=(status,message)=>{throw new OpsError(status,message);};
const rounded=n=>Math.round(n*1e6)/1e6;
const eligible=run=>run.candidates.filter(c=>c.eligible);
export function goalEvidence(run,feedback){
  const keys=new Set(eligible(run).map(c=>c.strategy));
  return feedback.filter(e=>e.objective===run.objective&&e.target===run.target&&
    (e.measurementKey??null)===(run.measurementKey??null)&&keys.has(e.strategy)&&
    e.provenance==="operator-attested"&&typeof e.success==="boolean"&&
    typeof e.actualScore==="number"&&Number.isFinite(e.actualScore)&&e.actualScore>=0&&e.actualScore<=100&&
    e.success===(e.actualScore>=run.target))
    .map(e=>({id:e.id,strategy:e.strategy,objective:e.objective,target:e.target,success:e.success,actualScore:e.actualScore}))
    .sort((a,b)=>a.id.localeCompare(b.id));
}
export function assessAdaptiveGoal(run,report,feedback) {
  const evidence=goalEvidence(run,feedback);
  const input={objective:run.objective,target:run.target,resourceLimit:run.resourceLimit,riskAversion:run.riskAversion,
    candidates:run.candidates.map(c=>({key:c.strategy,costUsd:c.costUsd,resources:c.resources,scenarios:c.scenarios}))};
  const updated=evaluateQuantum(input,evidence);
  const prior=new Map(run.candidates.map(c=>[c.strategy,c]));
  const alternatives=eligible(updated).map(c=>({
    strategy:c.strategy,utility:c.utility,expected:c.expected,downside:c.downside,resources:c.resources,
    priorChance:prior.get(c.strategy).calibratedTargetChance,currentChance:c.calibratedTargetChance,
    priorTrials:prior.get(c.strategy).observedTrials,observedTrials:c.observedTrials,
    newTrials:Math.max(0,c.observedTrials-prior.get(c.strategy).observedTrials),
    successes:evidence.filter(e=>e.strategy===c.strategy&&e.success).length,
    misses:evidence.filter(e=>e.strategy===c.strategy&&!e.success).length
  })).sort((a,b)=>b.currentChance-a.currentChance||b.utility-a.utility||a.resources-b.resources||a.strategy.localeCompare(b.strategy));
  const baseline=alternatives.find(c=>c.strategy===run.recommendation);
  const leader=alternatives[0];
  const newOutcomes=alternatives.reduce((sum,c)=>sum+c.newTrials,0);
  // The controller's original risk-adjusted recommendation is preserved.
  // New evidence can redirect the next validation step, never dispatch work.
  const alternative=baseline&&leader&&leader.strategy!==baseline.strategy&&
    leader.currentChance>baseline.currentChance&&newOutcomes>0&&
    (baseline.newTrials>0||leader.newTrials>0)?leader:null;
  const disposition=!baseline?"no-eligible-strategy":alternative?"validate-alternative":
    baseline.misses>0?"recheck-baseline":"review-baseline";
  const focus=alternative?.strategy??baseline?.strategy??null;
  const obstacles=[...report.cautions];
  if(newOutcomes)obstacles.push("New matching outcomes were incorporated; the original evaluation and peer review remain unchanged.");
  if(baseline?.misses)obstacles.push("The baseline strategy has one or more attested target misses.");
  if(alternative)obstacles.push("The confidence leader now differs from the baseline; compare downside, capacity and observed evidence before changing course.");
  if(!baseline)obstacles.push("No strategy is eligible under the original cost and resource constraints.");
  return {method:"classical-adaptive-goal-review",baseline:run.recommendation,confidenceLeader:leader?.strategy??null,
    focus,disposition,newOutcomes,alternatives,blocked:updated.candidates.filter(c=>!c.eligible)
      .map(c=>({strategy:c.strategy,reason:c.blockedReason})),obstacles:[...new Set(obstacles)],
    source:run.source??"controller-input",target:run.target,resourceLimit:run.resourceLimit,riskAversion:run.riskAversion,
    scoreMeasure:run.financeEvidence?.scoreMeasure??run.executiveEvidence?.scoreMeasure??run.businessEvidence?.scoreMeasure??run.provenance?.scoreMeasure??"Controller-defined normalized score",
    resourceUnit:run.financeEvidence?.resourceUnit??run.executiveEvidence?.resourceUnit??run.businessEvidence?.resourceUnit??run.provenance?.resourceUnit??"Controller-defined resource unit",
    additionalSpendUsd:0,outcomeStatus:"advisory-only",
    peerAgreement:report.agreement,reviewedVotes:report.votes,
    evidenceDigest:hash(evidence)};
}
function gate(s,t,runId){
  const profile=s.tenant(t);
  const root=effectiveAgent(s,t,quantumCoordinator[0]);
  return !s.globalStop()&&!profile.paused&&profile.budget===0&&profile.allowedActions.includes("research")&&
    !!root&&!root.paused&&!root.retired;
}
export function adaptiveGoalContext(s,t,runId,requireAvailable=true){
  const run=s.get(t,"quantum-run",id(runId));
  if(!run)fail(404,"Quantum evaluation not found in this company.");
  const review=s.get(t,"quantum-review",run.id);
  if(!review?.report||review.runDigest!==hash(run))fail(409,"Complete the specialist review of this evaluation first.");
  const businessFresh=businessEvidenceCurrent(s,t,run),executiveFresh=executiveEvidenceCurrent(s,t,run),financeFresh=financeEvidenceCurrent(s,t,run),fresh=businessFresh&&executiveFresh&&financeFresh;
  if(requireAvailable&&!financeFresh)fail(409,"Financial report evidence changed; prepare a fresh evaluation.");
  if(requireAvailable&&!executiveFresh)fail(409,"Executive source evidence changed; prepare a fresh evaluation.");
  if(requireAvailable&&!fresh)fail(409,"Business evidence changed; prepare a fresh evaluation.");
  const available=fresh&&gate(s,t,run.id);
  if(requireAvailable&&!available)fail(403,"Adaptive Quantum planning is paused or lacks zero-cost research permission.");
  const view=assessAdaptiveGoal(run,review.report,s.list(t,"quantum-feedback"));
  if(!businessFresh)view.obstacles.push("Business source evidence changed; prepare a fresh evaluation before proceeding.");
  if(!financeFresh)view.obstacles.push("Financial report evidence changed; prepare a fresh evaluation before proceeding.");
  if(!executiveFresh)view.obstacles.push("Executive source evidence changed; prepare a fresh evaluation before proceeding.");
  const checkpoint=hash([s.environment,t,run.id,hash(run),hash(review.report),view.evidenceDigest,
    s.tenant(t).revision,s.db.prepare("SELECT COALESCE(MAX(seq),0) AS seq FROM audit WHERE type='global.stop'").get().seq]);
  const {evidenceDigest,...summary}=view;
  return {runId:run.id,objective:run.objective,environment:s.environment,available,checkpoint,...summary};
}
export function adaptiveGoalViews(s,t,runs){
  return runs.filter(r=>s.get(t,"quantum-review",r.id)?.report)
    .map(r=>adaptiveGoalContext(s,t,r.id,false));
}
export function formatAdaptiveArtifact(v){
  const pc=n=>(n*100).toFixed(1)+"%";
  const focus=v.focus??"None";
  return [
    "# Quantum adaptive goal review",
    "Decision support only — no external execution, new spending, or independent evidence verification.",
    "Company scope: "+v.tenant+"; Evaluation: "+v.runId+"; Environment: "+v.environment,
    "Objective: "+v.objective,
    "Baseline risk-adjusted recommendation: "+(v.baseline??"None"),
    "Current calibrated-confidence leader: "+(v.confidenceLeader??"None"),
    "Recommended next validation focus: "+focus+" ("+v.disposition+")",
    "Target: "+v.target+" / 100; Resource limit: "+v.resourceLimit+"; Risk aversion: "+v.riskAversion,
    "Score measure: "+v.scoreMeasure+"; Resource unit: "+v.resourceUnit,
    "New matching attested outcomes since evaluation: "+v.newOutcomes,
    "",
    "## Eligible approaches",
    ...v.alternatives.map(c=>"- "+c.strategy+": prior → current target chance "+pc(c.priorChance)+" → "+pc(c.currentChance)+
      "; observed "+c.observedTrials+" ("+c.successes+" met, "+c.misses+" missed); risk-adjusted score "+c.utility+
      "; downside "+c.downside+"; resources "+c.resources),
    ...(v.alternatives.length?[]:["- None."]),
    "## Blocked approaches",
    ...v.blocked.map(c=>"- "+c.strategy+": "+c.reason),
    ...(v.blocked.length?[]:["- None."]),
    "## Obstacles and prior specialist findings",
    ...v.obstacles.map(c=>"- "+c),
    ...(v.obstacles.length?[]:["- No additional obstacles identified from recorded inputs; assumptions still need verification."]),
    "## Next checks",
    "1. Verify the source, score measure, cost and available resources against current local records.",
    "2. "+(v.disposition==="no-eligible-strategy"?"Prepare a new feasible zero-cost evaluation.":v.disposition==="validate-alternative"?
      "Compare "+focus+" with the baseline under the same measure and constraints; validate the alternative before any change.":
      "Recheck "+focus+" against the observed results and downside risk before continuing."),
    "3. Record actual outcomes only after checking the evidence; create a fresh adaptive planning task after new evidence or revised assumptions.",
    "4. Stop if permissions, costs or resource limits change. Obtain separate authorization before any real-world action.",
    "",
    "Context checkpoint: "+v.checkpoint,
    "All probabilities are scenario assumptions calibrated with operator-attested outcomes, not independently verified predictions."
  ].join("\n");
}
