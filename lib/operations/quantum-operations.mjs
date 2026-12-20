// Authenticated operations store adapter; called inside its existing transaction.
import { randomUUID } from "node:crypto";
import { OpsError, id, hash } from "./csv.mjs";
import { financeView,resolveFinance } from "./quantum-finance.mjs";
import { executiveView, resolveExecutive } from "./quantum-executive.mjs";
import { businessQuantumView, resolveBusinessEvidence } from "./quantum-business.mjs";
import { adaptiveGoalViews } from "./quantum-goal.mjs";
import { quantumReviewView } from "./quantum-coordination.mjs";
import { quantumProposalLimits } from "./quantum-proposal.mjs";
import { evaluateQuantum, quantumLimits } from "./quantum-intelligence.mjs";
const fail = (status,message) => { throw new OpsError(status,message); };
const only = (p, allowed) => {
  if (!p || typeof p!=="object" || Array.isArray(p) || Object.keys(p).some(k=>!allowed.includes(k)))
    fail(400,"Unsupported Quantum Intelligence command fields.");
};
const policy = (store, tenant) => {
  store.assertRunning(tenant);
  const profile = store.tenant(tenant);
  if (profile.budget !== 0 || !profile.allowedActions.includes("research"))
    fail(403,"Quantum Intelligence requires the company's zero-cost research permission.");
};
// Capture policy without retaining an open database transaction during local inference.
// Audit sequence detects an emergency stop even if released during generation.
export function quantumProposalContext(store,tenant) {
  policy(store,tenant);
  if(store.list(tenant,"quantum-proposal").length>=quantumProposalLimits.retained)
    fail(409,"Quantum AI draft retention limit reached.");
  return {revision:store.tenant(tenant).revision,
    globalStopSeq:store.db.prepare("SELECT COALESCE(MAX(seq),0) AS seq FROM audit WHERE type='global.stop'").get().seq};
}
export function saveQuantumProposal(store,tenant,context,request,draft,identity,actor) {
  const current=quantumProposalContext(store,tenant);
  if(current.revision!==context.revision||current.globalStopSeq!==context.globalStopSeq)
    fail(409,"Company or emergency-stop policy changed during generation. No draft was saved.");
  const proposal={id:randomUUID(),at:new Date().toISOString(),status:"awaiting-review",
    input:draft.input,notes:draft.notes,scoreMeasure:request.scoreMeasure,resourceUnit:request.resourceUnit,
    model:{requestedModel:identity.requestedModel,reportedModel:identity.reportedModel},
    source:"local-ai-estimates",reviewedRunId:null};
  store.put(tenant,"quantum-proposal",proposal.id,proposal);
  store.audit(tenant,actor,"quantum.proposed",proposal.id);
  return proposal;
}
// Canonical ordering avoids flagging JSON field-order differences as operator edits.
const inputHash=input=>hash([input.objective,input.target,input.resourceLimit,input.riskAversion,
  input.candidates.map(c=>[c.key,c.costUsd,c.resources,c.scenarios.map(s=>[s.probability,s.score])])]);
export function runQuantum(store, tenant, p, actor) {
  only(p,["op","tenant","input","proposalId","operatorReviewed","businessEvidence","executiveEvidence","financeEvidence"]);
  policy(store,tenant);
  if (store.list(tenant,"quantum-run").length >= quantumLimits.runs)
    fail(409,"Quantum Intelligence run retention limit reached; review records before continuing.");
  let proposal=null,measurementKey=null,business=null,executive=null,executiveInput=null,finance=null,financeInput=null;
  if(p.op==="quantum.finance.evaluate"||p.financeEvidence!==undefined){
    if(p.op!=="quantum.finance.evaluate"||p.operatorReviewed!==true||p.input!==undefined||p.businessEvidence!==undefined||p.executiveEvidence!==undefined||p.proposalId!==undefined)fail(400,"Review financial assumptions explicitly without replacing the derived evaluation input.");
    const {input,preview,...reviewed}=resolveFinance(store,tenant,p.financeEvidence);
    finance=reviewed;financeInput=input;measurementKey=finance.measurementKey;
  } else if(p.op==="quantum.executive.evaluate"||p.executiveEvidence!==undefined){
    if(p.op!=="quantum.executive.evaluate"||p.operatorReviewed!==true||p.input!==undefined||p.businessEvidence!==undefined||p.proposalId!==undefined)fail(400,"Review the executive assumptions explicitly without replacing the derived evaluation input.");
    const {input,preview,...reviewed}=resolveExecutive(store,tenant,p.executiveEvidence);
    executive=reviewed;executiveInput=input;measurementKey=executive.measurementKey;
  } else if(p.businessEvidence!==undefined){
    if(p.proposalId!==undefined||p.operatorReviewed!==true)fail(400,"Review business benchmarks and future assumptions explicitly; do not combine with an AI draft.");
    business=resolveBusinessEvidence(store,tenant,p.businessEvidence);
    if(p.input?.objective!==business.objective)fail(400,"Keep the business benchmark objective identifier.");
    measurementKey=business.measurementKey;
  } else if(p.proposalId!==undefined||p.operatorReviewed!==undefined) {
    if(p.operatorReviewed!==true||!p.proposalId)fail(400,"Review local AI assumptions explicitly before evaluation.");
    proposal=store.get(tenant,"quantum-proposal",id(p.proposalId));
    if(!proposal)fail(404,"AI strategy draft not found in this company.");
    if(proposal.reviewedRunId||Date.now()-Date.parse(proposal.at)>quantumProposalLimits.ttlMs)
      fail(409,"AI strategy draft was already reviewed or expired. Generate a fresh draft.");
    if(p.input?.objective!==proposal.input.objective)
      fail(400,"An AI draft must keep its original objective identifier.");
    measurementKey=hash([proposal.scoreMeasure.trim().toLowerCase()]);
  }
  const evidence=store.list(tenant,"quantum-feedback").filter(e=>(e.measurementKey??null)===measurementKey);
  const result=evaluateQuantum(financeInput??executiveInput??p.input,evidence);
  const run={id:randomUUID(),at:new Date().toISOString(),...result,
    source:finance?"finance-allocation-reviewed":executive?"executive-decision-reviewed":business?"business-evidence-reviewed":proposal?"local-ai-reviewed":"controller-input",measurementKey,
    ...(finance?{financeEvidence:finance,assumptions:finance.basis}:{}),
    ...(executive?{executiveEvidence:executive,assumptions:executive.basis}:{}),
    ...(business?{businessEvidence:business,assumptions:"Historical Controller-attested benchmarks; prospective probabilities, costs and resource requirements are separate Controller assumptions."}:{}),
    ...(proposal?{assumptions:"Local AI estimates reviewed by controller; no independent verification or autonomous execution.",
      provenance:{proposalId:proposal.id,model:proposal.model,scoreMeasure:proposal.scoreMeasure,
        resourceUnit:proposal.resourceUnit,operatorReviewed:true,inputEdited:inputHash(p.input)!==inputHash(proposal.input)}}:{})};
  store.put(tenant,"quantum-run",run.id,run);
  if(proposal)store.put(tenant,"quantum-proposal",proposal.id,{...proposal,status:"reviewed",reviewedRunId:run.id});
  store.audit(tenant,actor,"quantum.evaluated",run.id);
  return run;
}
export function recordQuantumFeedback(store, tenant, p, actor) {
  only(p,["op","tenant","runId","strategy","actualScore","evidenceRef","operatorVerified"]);
  policy(store,tenant);
  if (p.operatorVerified !== true) fail(400,"An operator must attest to actual outcome evidence.");
  const run = store.get(tenant,"quantum-run",id(p.runId));
  if (!run) fail(404,"Quantum Intelligence run not found in this company.");
  const strategy = id(p.strategy);
  if (!run.candidates.some(c=>c.strategy===strategy&&c.eligible)) fail(400,"Choose an eligible evaluated strategy.");
  if (typeof p.actualScore!=="number" || !Number.isFinite(p.actualScore) || p.actualScore<0 || p.actualScore>100)
    fail(400,"Actual score must be between 0 and 100.");
  // An opaque identifier only; no records, URLs, contact details or secret contents.
  const evidenceRef = id(p.evidenceRef);
  const feedbackId = run.id+":"+strategy;
  const existing = store.list(tenant,"quantum-feedback");
  if (store.get(tenant,"quantum-feedback",feedbackId) || existing.some(e=>e.evidenceRef===evidenceRef))
    fail(409,"This outcome or evidence reference has already been recorded.");
  if (existing.length>=quantumLimits.feedback) fail(409,"Quantum Intelligence feedback retention limit reached.");
  const feedback = {id:feedbackId,runId:run.id,objective:run.objective,strategy,target:run.target,
    actualScore:p.actualScore,success:p.actualScore>=run.target,evidenceRef,measurementKey:run.measurementKey??null,
    provenance:"operator-attested",at:new Date().toISOString()};
  store.put(tenant,"quantum-feedback",feedbackId,feedback);
  store.audit(tenant,actor,"quantum.feedback.recorded",run.id);
  return feedback;
}
export function quantumView(store, tenant) {
  const runs = store.list(tenant,"quantum-run").sort((a,b)=>b.at.localeCompare(a.at)||b.id.localeCompare(a.id));
  const profile=store.tenant(tenant), feedback=store.list(tenant,"quantum-feedback");
  const recentRuns=runs.slice(0,5), recentIds=new Set(recentRuns.map(r=>r.id));
  // The existing controller-only snapshot returns outcome summaries for
  // the displayed runs, not the private evidence record reference.
  const recentFeedback=feedback.filter(f=>recentIds.has(f.runId)).map(f=>({
    id:f.id,runId:f.runId,strategy:f.strategy,actualScore:f.actualScore,success:f.success
  }));
  const proposals=store.list(tenant,"quantum-proposal");
  const recentProposals=proposals.filter(p=>!p.reviewedRunId&&Date.now()-Date.parse(p.at)<=quantumProposalLimits.ttlMs)
    .sort((a,b)=>b.at.localeCompare(a.at)||b.id.localeCompare(a.id)).slice(0,3);
  return {method:"classical-scenario-analysis", status:store.globalStop()||profile.paused?"paused":
    profile.budget===0&&profile.allowedActions.includes("research")?"available":"permission-required",
    budgetUsd:0, runCount:runs.length, feedbackCount:feedback.length,
    recentRuns,recentFeedback,recentProposals,proposalCount:proposals.length,
    reviews:recentRuns.map(r=>quantumReviewView(store,tenant,r)).filter(Boolean),
    finance:financeView(store,tenant),executive:executiveView(store,tenant),businessComparisons:businessQuantumView(store,tenant),adaptiveGoals:adaptiveGoalViews(store,tenant,recentRuns)};
}
// A capability is not a registered background agent. Do not display synthetic
// activity; the graph reveals compiled evaluation paths, never company inputs.
export function quantumGraphNodes(paused) {
  const status=paused?"paused":"available";
  const core={id:"capability:quantum",label:"Quantum Intelligence",group:"specialist",status,depth:1,
    detail:"Local AI strategy drafts and classical scenario analysis; zero spend; advisory only"};
  const pathways=[
    ["expected","Expected outcome"],["risk","Downside & uncertainty"],
    ["calibration","Outcome calibration"],["resources","Resource optimization"],
    ["draft","Local AI strategy proposals"],["adaptive-goal","Adaptive goal planning"],["business","Business evidence benchmarks"],["executive","Executive growth decisions"],["finance","Financial allocation & profitability"]
  ].map(([key,label])=>({id:"capability:quantum:"+key,label,group:"specialist",status,depth:2,
    detail:"Compiled evaluation pathway; no separate worker or quantum hardware"}));
  return {nodes:[core,...pathways],edges:[{source:"core",target:core.id,type:"available"},
    ...pathways.map(n=>({source:core.id,target:n.id,type:"available"}))]};
}
