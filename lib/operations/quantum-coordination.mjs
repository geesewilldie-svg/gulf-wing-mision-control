// Tenant-scoped, deterministic peer review using the existing Operations job queue.
import { financeEvidenceCurrent } from "./quantum-finance.mjs";
import { executiveEvidenceCurrent } from "./quantum-executive.mjs";
import { businessEvidenceCurrent } from "./quantum-business.mjs";
import { OpsError, id, hash } from "./csv.mjs";
import { createSubagent, effectiveAgent } from "./subagents.mjs";
export const quantumCoordinator = ["quantum-coordinator","Quantum Review Coordinator","Intelligence","research"];
export const quantumReviewRoles = Object.freeze({
  outcomes:"Outcome & Evidence Analyst",
  risk:"Risk & Assumptions Challenger",
  resources:"Zero-Cost Resource Auditor"
});
const rootId=quantumCoordinator[0];
const fail=(status,message)=>{throw new OpsError(status,message);};
const stopSeq=s=>s.db.prepare("SELECT COALESCE(MAX(seq),0) AS seq FROM audit WHERE type='global.stop'").get().seq;
const dedupe=(reviewId,role)=>"quantum-review:"+reviewId+":"+role;
const deadline=24*60*60*1000;
const allowed=(s,t)=>{const p=s.tenant(t);return p.budget===0&&p.allowedActions.includes("research");};
const current=(s,t,r)=>allowed(s,t)&&!s.globalStop()&&!s.tenant(t).paused&&
  s.tenant(t).revision===r.revision&&stopSeq(s)===r.stopSeq&&Date.now()-Date.parse(r.at)<=deadline;
const round=n=>Math.round(n*1e6)/1e6;
const eligible=run=>run.candidates.filter(c=>c.eligible);
const rank=(cs,metric,direction=1)=>[...cs].sort((a,b)=>
  direction*(b[metric]-a[metric])||a.resources-b.resources||a.strategy.localeCompare(b.strategy));
export function reviewPayload(p){
  if(Object.keys(p).length!==1||typeof p.quantumReviewId!=="string")fail(400,"Choose an exact saved Quantum review.");
  return {quantumReviewId:id(p.quantumReviewId)};
}
function assigned(s,t,a,p) {
  if(typeof p.quantumReviewId!=="string")return null;
  const r=s.get(t,"quantum-review",p.quantumReviewId);
  const role=a?.taskKey;
  if(!r||a?.rootId!==rootId||a.parentId!==rootId||!Object.hasOwn(quantumReviewRoles,role??"")||
    r.assignments[role]?.agent!==a.id)return null;
  return {r,role};
}
// Generic queue/scheduler commands cannot manufacture or reroute council work.
export function assertQuantumQueue(s,t,agent,action,p,key) {
  const a=effectiveAgent(s,t,agent);
  if(a?.rootId!==rootId&&!Object.hasOwn(p,"quantumReviewId"))return;
  const v=action==="research"&&assigned(s,t,a,p);
  if(!v||key!==dedupe(v.r.id,v.role))fail(403,"Quantum peer jobs must be assigned by the saved review coordinator.");
}
export function quantumJobBlock(s,t,a,action,p) {
  if(a?.rootId!==rootId&&!Object.hasOwn(p,"quantumReviewId"))return null;
  const v=action==="research"&&assigned(s,t,a,p);
  if(!v||!current(s,t,v.r)||v.r.report)return "Quantum review is unavailable or its policy changed.";
  const run=s.get(t,"quantum-run",v.r.runId);
  if(!run||hash(run)!==v.r.runDigest||!businessEvidenceCurrent(s,t,run)||!executiveEvidenceCurrent(s,t,run)||!financeEvidenceCurrent(s,t,run))return "Saved evaluation changed; peer review is blocked.";
  return null;
}
export function startQuantumReview(s,t,p,actor) {
  if(Object.keys(p).some(k=>!["op","tenant","runId"].includes(k)))fail(400,"Choose only a saved Quantum evaluation.");
  s.assertRunning(t);
  if(!allowed(s,t))fail(403,"Quantum review requires zero-cost research permission.");
  const runId=id(p.runId),run=s.get(t,"quantum-run",runId);
  if(!run)fail(404,"Quantum evaluation not found in this company.");
  if(!businessEvidenceCurrent(s,t,run))fail(409,"Business evidence changed; prepare a fresh evaluation.");
  if(!financeEvidenceCurrent(s,t,run))fail(409,"Financial report evidence changed; prepare a fresh evaluation.");
  if(!executiveEvidenceCurrent(s,t,run))fail(409,"Executive source evidence changed; prepare a fresh evaluation.");
  const existing=s.get(t,"quantum-review",runId);
  if(existing)return existing;
  const root=effectiveAgent(s,t,rootId);
  if(!root||root.paused||root.retired)fail(409,"Quantum coordinator is paused.");
  // Create only fixed named logical roles, inheriting the coordinator's
  // research permission, mode and zero budget. No arbitrary role delegation.
  const assignments={};
  for(const [key,name] of Object.entries(quantumReviewRoles)){
    const child=createSubagent(s,t,{parentId:rootId,taskKey:key,name},actor);
    if(child.paused||child.retired)fail(409,"A Quantum review specialist is paused or retired.");
    assignments[key]={agent:child.id,jobId:null};
  }
  const review={id:run.id,runId:run.id,runDigest:hash(run),at:new Date().toISOString(),
    revision:s.tenant(t).revision,stopSeq:stopSeq(s),assignments,report:null};
  s.put(t,"quantum-review",review.id,review);
  for(const [role,a] of Object.entries(assignments)){
    const job=s.enqueue(t,a.agent,"research",{quantumReviewId:review.id},dedupe(review.id,role),actor);
    if(job.state==="blocked")fail(409,job.reason);
    a.jobId=job.id;
  }
  s.put(t,"quantum-review",review.id,review);
  s.audit(t,actor,"quantum.review.requested",review.id);
  return review;
}
// Each specialist independently computes a different reproducible assessment of
// the same reviewed estimates. They do not claim separate model inference.
export function assessQuantumRole(run,role){
  const cs=eligible(run);
  if(role==="outcomes"){
    const ranked=rank(cs,"expected"),best=ranked[0];
    return {role,preferred:best?.strategy??null,
      evidenceGaps:cs.filter(c=>c.observedTrials<5).map(c=>({strategy:c.strategy,observedTrials:c.observedTrials})),
      expectedRanking:ranked.map(c=>({strategy:c.strategy,score:c.expected})),
      targetRanking:rank(cs,"calibratedTargetChance").map(c=>({strategy:c.strategy,chance:c.calibratedTargetChance})),
      note:"Fewer than five matching attested outcomes is flagged for additional evidence; even more outcomes do not verify forecasts."};
  }
  if(role==="risk"){
    const preferred=rank(cs,"downside")[0]?.strategy??null;
    const sensitivity=[0,0.25,0.5,0.75,1].map(weight=>{
      const ranked=rank(cs.map(c=>({...c,stressUtility:round((1-weight)*c.expected+weight*c.downside)})),"stressUtility");
      return {riskAversion:weight,preferred:ranked[0]?.strategy??null};
    });
    // Lower every estimated outcome by 10 normalized score points; this is a
    // sensitivity exercise, not a probability forecast or extra scenario evidence.
    const stress=cs.map(c=>({strategy:c.strategy,targetChance:round(c.scenarios
      .filter(s=>Math.max(0,s.score-10)>=run.target).reduce((a,s)=>a+s.probability,0))}));
    return {role,preferred,sensitivity,stress,rankingSensitive:new Set(sensitivity.map(x=>x.preferred)).size>1,
      note:"Stress test: all assumed outcomes reduced by ten score points; risk preferences swept across five weights."};
  }
  if(role==="resources"){
    const preferred=rank(cs,"resources",-1)[0]?.strategy??null;
    return {role,preferred,resourceRanking:rank(cs,"resources",-1).map(c=>({strategy:c.strategy,resources:c.resources})),
      blocked:run.candidates.filter(c=>!c.eligible).map(c=>({strategy:c.strategy,reason:c.blockedReason})),
      headroom:cs.map(c=>({strategy:c.strategy,remaining:round(run.resourceLimit-c.resources)})),
      note:"Eligibility uses entered cost and resource assumptions, not external price or capacity verification."};
  }
  fail(400,"Unknown Quantum review role.");
}
export function executeQuantumReview(s,j){
  const a=effectiveAgent(s,j.tenant,j.agent),v=assigned(s,j.tenant,a,j.payload);
  if(!v||v.r.assignments[v.role].jobId!==j.id||quantumJobBlock(s,j.tenant,a,j.action,j.payload))
    fail(403,"Quantum peer review assignment or policy is no longer current.");
  const run=s.get(j.tenant,"quantum-run",v.r.runId);
  return {reviewId:v.r.id,runDigest:v.r.runDigest,...assessQuantumRole(run,v.role)};
}
export function synthesizeQuantumReview(s,j){
  const t=j.tenant,r=s.get(t,"quantum-review",j.payload.quantumReviewId);
  if(!r||r.report||!current(s,t,r))return;
  const jobs=Object.entries(r.assignments).map(([role,a])=>({role,job:s.job(t,a.jobId)}));
  if(jobs.some(({role,job})=>job.state!=="completed"||job.agent!==r.assignments[role].agent||
    job.result?.role!==role||job.result?.reviewId!==r.id||job.result?.runDigest!==r.runDigest))return;
  const run=s.get(t,"quantum-run",r.runId);
  if(!run||hash(run)!==r.runDigest||!businessEvidenceCurrent(s,t,run)||!executiveEvidenceCurrent(s,t,run)||!financeEvidenceCurrent(s,t,run))return;
  const votes=jobs.map(({role,job})=>({role,preferred:job.result.preferred}));
  const distinct=[...new Set(votes.map(v=>v.preferred))];
  const agreement=!run.recommendation?"no-eligible-strategy":distinct.length===1&&distinct[0]===run.recommendation?
    "aligned-with-baseline":"tradeoffs-require-review";
  const outcome=jobs.find(x=>x.role==="outcomes").job.result;
  const risk=jobs.find(x=>x.role==="risk").job.result;
  const resource=jobs.find(x=>x.role==="resources").job.result;
  const cautions=[];
  if(outcome.evidenceGaps.length)cautions.push("Limited attested evidence for one or more eligible strategies.");
  if(risk.rankingSensitive)cautions.push("Preferred strategy changes when risk aversion changes.");
  if(run.recommendation&&risk.stress.find(x=>x.strategy===run.recommendation)?.targetChance===0)
    cautions.push("The baseline recommendation misses the target in every ten-point downside stress scenario.");
  if(resource.blocked.length)cautions.push("Ineligible strategies stay excluded.");
  if(agreement==="tradeoffs-require-review")cautions.push("Specialists or the baseline prefer different strategies; review the tradeoffs.");
  const report={at:new Date().toISOString(),agreement,baselineRecommendation:run.recommendation,
    votes,cautions,method:"deterministic-specialist-review",additionalSpendUsd:0,outcomeStatus:"advisory-only"};
  s.put(t,"quantum-review",r.id,{...r,report});
  s.audit(t,"worker:"+rootId,"quantum.review.completed",r.id);
}
export function quantumReviewView(s,t,run){
  const r=s.get(t,"quantum-review",run.id);
  if(!r)return null;
  const reviews=Object.entries(r.assignments).map(([role,a])=>{
    const job=s.job(t,a.jobId);
    const approval=s.db.prepare("SELECT id,expires FROM approvals WHERE tenant=? AND job=? AND state='pending'").get(t,job.id);
    return {role,name:quantumReviewRoles[role],agent:a.agent,jobId:job.id,state:job.state,
      ...(approval&&approval.expires>Date.now()?{approvalId:approval.id,approvalExpires:approval.expires}:{}),
      ...(job.state==="completed"?{result:job.result}:{})};
  });
  const stale=!r.report&&!current(s,t,r);
  const businessStale=!businessEvidenceCurrent(s,t,run),executiveStale=!executiveEvidenceCurrent(s,t,run),financeStale=!financeEvidenceCurrent(s,t,run);
  const failed=reviews.some(x=>["blocked","error","uncertain"].includes(x.state)||(x.state==="approval"&&!x.approvalId));
  return {runId:run.id,at:r.at,status:financeStale?"financial-evidence-changed":executiveStale?"executive-evidence-changed":businessStale?"business-evidence-changed":r.report?"completed":stale?"policy-changed-or-expired":failed?"incomplete":"pending",
    reviews,report:r.report};
}
