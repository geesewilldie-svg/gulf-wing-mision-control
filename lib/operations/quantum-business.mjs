// Deterministic business benchmarks, never estimates or authorization.
import { OpsError, id, hash, text } from "./csv.mjs";
const fail=(status,message)=>{throw new OpsError(status,message);};
const kind="performance-observation";
const metrics=["conversion","margin","leads"];
const round=n=>Math.round(n*1e6)/1e6;
const values=r=>{
  const contribution=[r.revenueCents,r.spendCents,r.directCostCents].some(x=>x==null)?null:r.revenueCents-r.spendCents-r.directCostCents;
  return {leads:r.leads,conversion:r.leads>0&&r.won!=null?round(100*r.won/r.leads):null,
    margin:r.revenueCents>0&&contribution!==null?round(100*contribution/r.revenueCents):null,
    contributionCents:contribution,costPerLeadCents:r.leads>0&&r.spendCents!=null?round(r.spendCents/r.leads):null};
};
const same=(a,b)=>a.campaignId===b.campaignId&&a.channel===b.channel&&a.account===b.account;
const source=r=>({id:r.id,revision:r.revision,start:r.start,end:r.end,observedAt:r.observedAt,values:values(r)});
function comparison(a,b){
  const prior=source(a),current=source(b),signals=[];
  for(const [key,label,direction] of [["leads","Lead volume",1],["conversion","Lead conversion",1],["margin","Attributed contribution margin",1],["contributionCents","Attributed contribution",1],["costPerLeadCents","Cost per lead",-1]]){
    const old=prior.values[key],now=current.values[key];
    if(old===null||now===null)continue;
    if((now-old)*direction<0)signals.push(label+" worsened; investigate the underlying evidence before changing strategy.");
  }
  const availableMetrics=metrics.filter(key=>prior.values[key]!==null&&current.values[key]!==null);
  return {cohortKey:hash([b.campaignId,b.channel,b.account,b.end-b.start]),campaignId:b.campaignId,channel:b.channel,prior,current,
    availableMetrics,signals,sourceDigest:hash([prior,current]),basis:"Controller-attested historical benchmarks; attribution is not audited profit or a future prediction."};
}
export function businessQuantumView(store,t,rows=store.list(t,kind)){
  const sorted=[...rows].sort((a,b)=>b.end-a.end||a.id.localeCompare(b.id));
  const pairs=sorted.flatMap(b=>{const a=sorted.find(a=>same(a,b)&&a.end===b.start&&a.end-a.start===b.end-b.start);return a?[comparison(a,b)]:[];});
  return {pairCount:pairs.length,comparisons:pairs.slice(0,20),limited:pairs.length>20,budgetUsd:0,
    basis:"Same campaign, channel and account; adjacent equal-length completed periods. Missing metrics are unknown. No cross-cohort totals or forecasts."};
}
function pairFor(store,t,currentObservationId){
  const b=store.get(t,kind,id(currentObservationId));
  if(!b)fail(404,"Business observation not found in this company.");
  const a=store.list(t,kind).find(a=>same(a,b)&&a.end===b.start&&a.end-a.start===b.end-b.start);
  if(!a)fail(409,"A comparable adjacent observation is required.");
  return comparison(a,b);
}
function only(p,fields){
  if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).some(k=>!fields.includes(k)))fail(400,"Unsupported business evidence fields.");
}
function policy(s,t){
  s.assertRunning(t);
  const p=s.tenant(t);
  if(p.budget!==0||!p.allowedActions.includes("research"))fail(403,"Business Quantum Intelligence requires zero-cost research permission.");
  return [p.revision,s.db.prepare("SELECT COALESCE(MAX(seq),0) AS seq FROM audit WHERE type='global.stop'").get().seq];
}
function context(s,t,p){
  const status=policy(s,t);
  const pair=pairFor(s,t,p.currentObservationId),metric=p.metric;
  if(!metrics.includes(metric)||!pair.availableMetrics.includes(metric))fail(400,"Select a metric known in both comparable periods.");
  const benchmark=metric==="leads"?p.benchmark:null;
  if(metric==="leads"&&(!Number.isSafeInteger(benchmark)||benchmark<=0||benchmark>1e12))fail(400,"Lead-volume benchmark must be a positive integer.");
  if(metric!=="leads"&&p.benchmark!=null)fail(400,"Only lead-volume scoring uses a benchmark.");
  const resourceUnit=text(p.resourceUnit,80);
  const score=x=>round(Math.max(0,Math.min(100,metric==="leads"?100*x/benchmark:x)));
  const scoreMeasure=metric==="leads"?"Lead target attainment (benchmark: "+benchmark+" leads)":metric==="conversion"?"Lead conversion percent":"Attributed contribution margin percent (clamped to 0–100)";
  const measurementKey=hash(["business",pair.cohortKey,metric,benchmark,resourceUnit]);
  return {currentObservationId:pair.current.id,metric,benchmark,resourceUnit,scoreMeasure,objective:"business-"+measurementKey.slice(0,40),
    measurementKey,checkpoint:hash([s.environment,t,status,pair.sourceDigest,measurementKey]),pair,
    priorScore:score(pair.prior.values[metric]),currentScore:score(pair.current.values[metric])};
}
export function prepareBusinessContext(s,t,p){
  only(p,["op","tenant","currentObservationId","metric","benchmark","resourceUnit"]);
  return context(s,t,p);
}
export function resolveBusinessEvidence(s,t,p){
  only(p,["currentObservationId","metric","benchmark","resourceUnit","checkpoint"]);
  const c=context(s,t,p);
  if(p.checkpoint!==c.checkpoint)fail(409,"Business evidence or policy changed; refresh benchmarks and review again.");
  return c;
}
export function businessEvidenceCurrent(s,t,run){
  if(!run?.businessEvidence)return true;
  try{return pairFor(s,t,run.businessEvidence.currentObservationId).sourceDigest===run.businessEvidence.pair.sourceDigest;}
  catch{return false;}
}
