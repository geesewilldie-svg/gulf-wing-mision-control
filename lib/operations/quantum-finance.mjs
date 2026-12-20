// Company-scoped, controller-attested operating reports and advisory allocation.
import {OpsError,date,id,hash} from "./csv.mjs";
import {evaluateQuantum,quantumLimits} from "./quantum-intelligence.mjs";
export const financeAgent=["financial-management","Financial Management Advisor","Executive","summary"];
const kind="financial-period",day=86400000;
const fail=(status,message)=>{throw new OpsError(status,message);};
const only=(p,keys)=>{if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).some(k=>!keys.includes(k)))fail(400,"Unsupported financial management fields.");};
const money=(v,min=0,max=1e12)=>{if(!Number.isSafeInteger(v)||v<min||v>max)fail(400,"Financial amounts must be explicit integer USD cents within permitted bounds.");return v;};
const num=(v,min,max,name)=>{if(typeof v!=="number"||!Number.isFinite(v)||v<min||v>max)fail(400,name+" is outside its permitted range.");return v;};
const integer=(v,min,max,name)=>{num(v,min,max,name);if(!Number.isSafeInteger(v))fail(400,name+" must be a whole number.");return v;};
const round=v=>Math.round(v*1e6)/1e6;
const fields=["revenueCents","directCostCents","overheadCents","cashCents","reserveCents","unreservedCommitmentsCents"];
const dateStart=value=>{const d=date(value);if(!d)fail(400,"Both reporting period dates are required.");return Date.parse(d+"T00:00:00Z");};
const rowDigest=r=>hash([r.id,r.revision,r.start,r.end,r.basis,r.observedAt,r.sourceRef,...fields.map(k=>r[k])]);
function rows(s,t){return s.list(t,kind).sort((a,b)=>b.end-a.end||a.id.localeCompare(b.id));}
function metrics(r){
  const operatingContributionCents=r.revenueCents-r.directCostCents-r.overheadCents;
  return {operatingContributionCents,operatingMarginPercent:r.revenueCents>0?round(100*operatingContributionCents/r.revenueCents):null,
    cashHeadroomCents:r.cashCents-r.reserveCents-r.unreservedCommitmentsCents};
}
function report(r){return {...r,...metrics(r),digest:rowDigest(r)};}
function policy(s,t){
  s.assertRunning(t);
  const p=s.tenant(t),agent=s.get(t,"agent",financeAgent[0]);
  if(p.budget!==0||!p.allowedActions.includes("research")||!agent||agent.paused)fail(403,"Financial allocation requires active zero-cost research permission.");
  return [p.revision,s.db.prepare("SELECT COALESCE(MAX(seq),0) AS seq FROM audit WHERE type='global.stop'").get().seq,
    s.db.prepare("SELECT COALESCE(MAX(seq),0) AS seq FROM audit WHERE tenant=? AND type='agent.updated' AND ref=?").get(t,financeAgent[0]).seq];
}
export function recordFinance(s,t,p,actor,now=Date.now()){
  only(p,["op","tenant","startDate","endDate","observedAt","sourceRef","basis","currency","verified","revision",...fields]);
  s.assertRunning(t);
  if(p.verified!==true)fail(400,"Explicit Controller attestation of the financial source is required.");
  if(p.currency!=="USD"||!["cash","accrual"].includes(p.basis))fail(400,"Select USD and the reporting basis used in your records.");
  const start=dateStart(p.startDate),end=dateStart(p.endDate);
  if(start>=end||end>now||end-start>366*day)fail(400,"Use a completed reporting period of 1–366 days (exclusive end).");
  const observedAt=typeof p.observedAt==="string"?Date.parse(p.observedAt):NaN;
  if(!Number.isFinite(observedAt)||observedAt<end||observedAt>now)fail(400,"Use the actual evidence time after period close and no later than now.");
  const sourceRef=id(p.sourceRef),values=Object.fromEntries(fields.map(k=>[k,money(p[k])]));
  const key=hash([t,start,end]),old=s.get(t,kind,key);
  const revision=integer(p.revision,0,Number.MAX_SAFE_INTEGER,"Report revision");
  if(revision!==(old?.revision??0))fail(409,"Refresh the currently saved report revision.");
  const data={id:key,start,end,basis:p.basis,currency:"USD",observedAt,sourceRef,...values,revision:revision+1,recordedAt:now};
  const same=old&&old.basis===data.basis&&old.observedAt===observedAt&&old.sourceRef===sourceRef&&fields.every(k=>old[k]===data[k]);
  if(same)return old;
  if(old&&observedAt<=old.observedAt)fail(409,"Corrections require newer evidence.");
  const reports=rows(s,t);
  if(reports.some(r=>r.id!==key&&start<r.end&&r.start<end))fail(409,"Financial reporting periods may not overlap; correct the existing exact period instead.");
  if(!old&&reports.length>=500)fail(413,"Financial report retention limit reached.");
  s.put(t,kind,key,data);s.audit(t,actor,"finance.period-recorded",key);
  return data;
}
export function financeView(s,t){
  s.tenant(t);
  const reports=rows(s,t),latest=reports[0];
  const prior=latest&&reports.find(r=>r.end===latest.start&&r.end-r.start===latest.end-latest.start&&r.basis===latest.basis);
  return {state:latest?"reported":"needs-report",count:reports.length,limited:reports.length>20,
    reports:reports.slice(0,20).map(report),latestId:latest?.id??null,
    comparison:prior?{priorId:prior.id,contributionChangeCents:metrics(latest).operatingContributionCents-metrics(prior).operatingContributionCents}:null,
    budgetUsd:0,basis:"Controller-attested company operating figures, not audited accounts or proof of payment. Cash headroom is a reporting-date snapshot, never spending authority; no quote or campaign totals are imported."};
}
function sourceFor(s,t,recordId,revision){
  const row=s.get(t,kind,id(recordId)),latest=rows(s,t)[0];
  if(!row)fail(404,"Financial report not found in this company.");
  if(row.id!==latest?.id)fail(409,"Use the latest completed financial report for allocation analysis.");
  if(row.revision!==revision)fail(409,"Financial report changed; refresh the source.");
  const {sourceRef,recordedAt,...safe}=report(row);
  return safe;
}
function context(s,t,p){
  const currentPolicy=policy(s,t);
  const source=sourceFor(s,t,p.recordId,integer(p.revision,1,Number.MAX_SAFE_INTEGER,"Report revision"));
  const horizonMonths=integer(p.horizonMonths,1,36,"Planning horizon"),targetImprovementCents=money(p.targetImprovementCents,1);
  const resourceLimit=num(p.resourceLimit,0,1e6,"Available staff-hours"),riskAversion=num(p.riskAversion,0,1,"Downside weighting");
  if(!Array.isArray(p.candidates)||p.candidates.length<2||p.candidates.length>quantumLimits.candidates)fail(400,"Provide 2–12 allocation options.");
  const candidates=p.candidates.map(c=>{
    only(c,["key","resources","scenarios"]);
    const key=id(c.key),resources=num(c.resources,0,1e6,"Reserved staff-hours");
    if(!Array.isArray(c.scenarios)||!c.scenarios.length||c.scenarios.length>quantumLimits.scenarios)fail(400,"Provide 1–16 scenarios per option.");
    const scenarios=c.scenarios.map(o=>{
      only(o,["probability","revenueChangeCents","costSavingsCents","additionalExpenseCents","capitalOutlayCents"]);
      const probability=num(o.probability,0,1,"Scenario probability"),revenueChangeCents=money(o.revenueChangeCents,-1e12),
        costSavingsCents=money(o.costSavingsCents),additionalExpenseCents=money(o.additionalExpenseCents,0,1e8),capitalOutlayCents=money(o.capitalOutlayCents,0,1e8);
      if(additionalExpenseCents+capitalOutlayCents>1e8)fail(400,"Combined incremental expense and capital outlay exceed evaluation bounds.");
      const improvementCents=revenueChangeCents+costSavingsCents-additionalExpenseCents;
      // Capital outlay affects spending eligibility, not operating contribution.
      const score=improvementCents>=targetImprovementCents?100:Math.min(99.999999,Math.floor(Math.max(0,100*improvementCents/targetImprovementCents)*1e6)/1e6);
      return {probability,revenueChangeCents,costSavingsCents,additionalExpenseCents,capitalOutlayCents,improvementCents,score};
    });
    const sum=scenarios.reduce((a,o)=>a+o.probability,0);
    if(Math.abs(sum-1)>1e-6)fail(400,"Scenario probabilities must sum to one for every option.");
    const supported=scenarios.filter(o=>o.probability>0);
    return {key,resources,scenarios,maxCashOutlayCents:Math.max(...scenarios.map(o=>o.additionalExpenseCents+o.capitalOutlayCents)),
      maxCapitalOutlayCents:Math.max(...scenarios.map(o=>o.capitalOutlayCents)),
      expectedImprovementCents:round(supported.reduce((a,o)=>a+o.probability/sum*o.improvementCents,0)),
      downsideImprovementCents:Math.min(...supported.map(o=>o.improvementCents))};
  });
  const measurementKey=hash(["finance-improvement",source.id,source.digest,horizonMonths,targetImprovementCents]);
  const objective="finance-"+measurementKey.slice(0,40);
  const input={objective,target:100,resourceLimit,riskAversion,candidates:candidates.map(c=>({
    key:c.key,resources:c.resources,costUsd:c.maxCashOutlayCents/100,scenarios:c.scenarios.map(o=>({probability:o.probability,score:o.score}))}))};
  const preview=evaluateQuantum(input);
  const checkpoint=hash([s.environment,t,currentPolicy,source,candidates,horizonMonths,targetImprovementCents,resourceLimit,riskAversion]);
  return {source,measurementKey,objective,horizonMonths,targetImprovementCents,resourceLimit,riskAversion,candidates,input,preview,checkpoint,
    scoreMeasure:"Incremental operating improvement target attainment over "+horizonMonths+" month(s), benchmark USD cents "+targetImprovementCents,
    resourceUnit:"staff-hours",basis:"Historical operating report plus separate operator-entered future estimates, not a forecast, audited net profit or spending authorization. All additional operating expenses and capital outlays gate eligibility without offset by estimated savings or cash."};
}
const planFields=["recordId","revision","horizonMonths","targetImprovementCents","resourceLimit","riskAversion","candidates"];
export function prepareFinance(s,t,p){only(p,["op","tenant",...planFields]);return context(s,t,p);}
export function resolveFinance(s,t,p){
  only(p,[...planFields,"checkpoint"]);const c=context(s,t,p);
  if(p.checkpoint!==c.checkpoint)fail(409,"Financial assumptions, report or policy changed; prepare a fresh comparison.");
  return c;
}
export function financeEvidenceCurrent(s,t,run){
  if(!run?.financeEvidence)return true;
  try{
    const e=run.financeEvidence,source=sourceFor(s,t,e.source.id,e.source.revision),agent=s.get(t,"agent",financeAgent[0]);
    return source.digest===e.source.digest&&!!agent&&!agent.paused;
  }catch{return false;}
}
export function financeCycle(s,t,agent){
  const v=financeView(s,t),latest=v.reports[0],runs=s.list(t,"quantum-run").filter(r=>r.financeEvidence).sort((a,b)=>b.at.localeCompare(a.at));
  return {state:"internal-financial-review",sourceState:v.state,agent:agent.name,environment:s.environment,reportCount:v.count,
    latest:latest?{reportId:latest.id,start:latest.start,end:latest.end,basis:latest.basis,revenueCents:latest.revenueCents,operatingContributionCents:latest.operatingContributionCents,
      operatingMarginPercent:latest.operatingMarginPercent,cashHeadroomCents:latest.cashHeadroomCents,comparison:v.comparison,cashAtReportingClose:true}:null,
    allocations:runs.slice(0,20).map(r=>({runId:r.id,sourceCurrent:financeEvidenceCurrent(s,t,r),horizonMonths:r.financeEvidence.horizonMonths,
      recommendation:r.recommendation,eligibleCount:r.candidates.filter(c=>c.eligible).length,reviewComplete:!!s.get(t,"quantum-review",r.id)?.report})),
    summaryLimited:runs.length>20,budget:0,spendAuthorized:0,transfersAuthorized:0,sent:0,published:0,handoffsQueued:0,basis:v.basis};
}
