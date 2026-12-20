// Controller-selected portfolio records + explicit financial scenario assumptions.
import {lstatSync, readFileSync} from "node:fs";
import path from "node:path";
import {OpsError,id,hash} from "./csv.mjs";
import {evaluateQuantum,quantumLimits} from "./quantum-intelligence.mjs";
export const portfolioTenant="gulf-wing-holdings";
export const executiveAgent=["executive-growth","Executive Growth Advisor","Executive","summary"];
const fail=(status,message)=>{throw new OpsError(status,message);};
const desks={"Gulf Wing Holding Company":["Governance decision","Finance review","Shared resource","Entity readiness"],
  "Future Ventures":["Opportunity","Market validation","Feasibility","Launch decision"]};
const statuses=["Planned","In progress","Blocked","Complete","Archived"];
const active=r=>["Planned","In progress","Blocked"].includes(r.status);
const only=(p,fields)=>{if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).some(k=>!fields.includes(k)))fail(400,"Unsupported executive decision fields.");};
const integer=(x,min,max,label)=>{if(!Number.isSafeInteger(x)||x<min||x>max)fail(400,label+" must be an integer from "+min+" to "+max+".");return x;};
const numeric=(x,min,max,label)=>{if(typeof x!=="number"||!Number.isFinite(x)||x<min||x>max)fail(400,label+" is outside its permitted range.");return x;};
const round=n=>Math.round(n*1e6)/1e6;
// Same trusted private root as the existing venture API, never a client-supplied path.
// Fail closed on malformed, missing or unreadable records; do not expose file contents.
function loadPortfolio(s){
  const target=path.join(s.ventureSourceRoot,"ventures.json");
  try{
    const stat=lstatSync(target);
    if(!stat.isFile()||stat.isSymbolicLink()||stat.size>8_000_000)throw Error("invalid source");
    const state=JSON.parse(readFileSync(target,"utf8"));
    if(!Number.isSafeInteger(state.revision)||state.revision<0||!Array.isArray(state.records)||state.records.length>1000)throw Error("invalid source");
    const ids=new Set(),records=[];
    for(const r of state.records){
      if(!r||typeof r.id!=="string"||!/^[a-zA-Z0-9-]{1,80}$/.test(r.id)||ids.has(r.id))throw Error("invalid record");
      ids.add(r.id);
      if(!Object.hasOwn(desks,r.venture))continue;
      if(!desks[r.venture].includes(r.category)||!statuses.includes(r.status)||typeof r.title!=="string"||!r.title.trim()||r.title.length>120||
        !Array.isArray(r.checks)||r.checks.length>12||r.checks.some(c=>!c||typeof c.done!=="boolean"||typeof c.label!=="string"))throw Error("invalid record");
      records.push({id:r.id,venture:r.venture,category:r.category,title:r.title,status:r.status,
        checked:r.checks.filter(c=>c.done).length,totalChecks:r.checks.length,digest:hash(r)});
    }
    return {revision:state.revision,records};
  }catch(e){
    if(e?.code==="ENOENT")return {revision:0,records:[]};
    fail(503,"Private venture source is unavailable; no executive decision was evaluated.");
  }
}
const publicSource=(r,revision)=>({id:r.id,venture:r.venture,category:r.category,title:r.title,status:r.status,
  checked:r.checked,totalChecks:r.totalChecks,revision,digest:r.digest});
function sourceFor(s,t,recordId,expectedRevision){
  if(t!==portfolioTenant)fail(403,"Portfolio decisions belong only to the isolated Holding company.");
  const v=loadPortfolio(s);
  if(expectedRevision!==undefined&&v.revision!==expectedRevision)fail(409,"Venture records changed; reload and review the decision.");
  const source=v.records.find(r=>r.id===id(recordId));
  if(!source||!active(source))fail(404,"Select an open Holding or Future Ventures decision record.");
  return publicSource(source,v.revision);
}
function policy(s,t){
  if(t!==portfolioTenant)fail(403,"Portfolio decisions belong only to the isolated Holding company.");
  s.assertRunning(t);
  const p=s.tenant(t),agent=s.get(t,"agent",executiveAgent[0]);
  if(p.budget!==0||!p.allowedActions.includes("research")||!agent||agent.paused)fail(403,"Executive decisions require active zero-cost research permission.");
  return [p.revision,s.db.prepare("SELECT COALESCE(MAX(seq),0) AS seq FROM audit WHERE type='global.stop'").get().seq,
    s.db.prepare("SELECT COALESCE(MAX(seq),0) AS seq FROM audit WHERE tenant=? AND type='agent.updated' AND ref=?").get(t,executiveAgent[0]).seq];
}
function context(s,t,p){
  const currentPolicy=policy(s,t);
  const source=sourceFor(s,t,p.recordId,integer(p.revision,0,Number.MAX_SAFE_INTEGER,"Venture revision"));
  const horizonMonths=integer(p.horizonMonths,1,36,"Planning horizon");
  const targetContributionCents=integer(p.targetContributionCents,1,1e12,"Contribution benchmark (cents)");
  const resourceLimit=numeric(p.resourceLimit,0,1e6,"Available staff-hours");
  const riskAversion=numeric(p.riskAversion,0,1,"Risk aversion");
  if(!Array.isArray(p.candidates)||p.candidates.length<2||p.candidates.length>quantumLimits.candidates)fail(400,"Provide 2–12 executive strategies.");
  const candidates=p.candidates.map(c=>{
    only(c,["key","resources","scenarios"]);
    const key=id(c.key),resources=numeric(c.resources,0,1e6,"Reserved staff-hours");
    if(!Array.isArray(c.scenarios)||!c.scenarios.length||c.scenarios.length>quantumLimits.scenarios)fail(400,"Provide 1–16 business scenarios per strategy.");
    const scenarios=c.scenarios.map(o=>{
      only(o,["probability","revenueCents","expenseCents"]);
      const probability=numeric(o.probability,0,1,"Scenario probability"),
        revenueCents=integer(o.revenueCents,0,1e12,"Incremental revenue (cents)"),
        expenseCents=integer(o.expenseCents,0,1e8,"All incremental expenses (cents)");
      return {probability,revenueCents,expenseCents,contributionCents:revenueCents-expenseCents,
        score:revenueCents-expenseCents>=targetContributionCents?100:Math.min(99.999999,Math.floor(Math.max(0,100*(revenueCents-expenseCents)/targetContributionCents)*1e6)/1e6)};
    });
    const sum=scenarios.reduce((a,o)=>a+o.probability,0);
    if(Math.abs(sum-1)>1e-6)fail(400,"Scenario probabilities must sum to one for every strategy.");
    const supported=scenarios.filter(o=>o.probability>0);
    return {key,resources,scenarios,maxExpenseCents:Math.max(...scenarios.map(o=>o.expenseCents)),
      expectedContributionCents:round(supported.reduce((a,o)=>a+o.probability/sum*o.contributionCents,0)),
      downsideContributionCents:Math.min(...supported.map(o=>o.contributionCents))};
  });
  // Includes the source ID, horizon and benchmark. Changed assumptions do not
  // mix with different decision measures or unrelated portfolio records.
  const measurementKey=hash(["executive-contribution",source.id,source.digest,horizonMonths,targetContributionCents]);
  const objective="executive-"+measurementKey.slice(0,40);
  const input={objective,target:100,resourceLimit,riskAversion,candidates:candidates.map(c=>({
    key:c.key,resources:c.resources,costUsd:c.maxExpenseCents/100,
    scenarios:c.scenarios.map(o=>({probability:o.probability,score:o.score}))}))};
  // Existing deterministic engine validates unique strategy IDs and bounds.
  const preview=evaluateQuantum(input);
  const checkpoint=hash([s.environment,t,currentPolicy,source,candidates,horizonMonths,targetContributionCents,resourceLimit,riskAversion]);
  return {source,measurementKey,objective,horizonMonths,targetContributionCents,resourceLimit,riskAversion,candidates,
    input,preview,checkpoint,scoreMeasure:"Incremental contribution target attainment over "+horizonMonths+" month(s), benchmark USD cents "+targetContributionCents,
    resourceUnit:"staff-hours",basis:"Controller-entered estimates only; gross receipts less all additional cash expense, not audited earnings. Costs in any scenario block a strategy even if revenue could cover them."};
}
const fields=["recordId","revision","horizonMonths","targetContributionCents","resourceLimit","riskAversion","candidates"];
export function prepareExecutive(s,t,p){
  only(p,["op","tenant",...fields]);
  return context(s,t,p);
}
export function resolveExecutive(s,t,p){
  only(p,[...fields,"checkpoint"]);
  const c=context(s,t,p);
  if(p.checkpoint!==c.checkpoint)fail(409,"Executive assumptions, policy or venture records changed; prepare a fresh comparison.");
  return c;
}
export function executiveEvidenceCurrent(s,t,run){
  if(!run?.executiveEvidence)return true;
  try{
    const e=run.executiveEvidence,source=sourceFor(s,t,e.source.id,e.source.revision);
    const agent=s.get(t,"agent",executiveAgent[0]);return source.digest===e.source.digest&&!!agent&&!agent.paused;
  }catch{return false;}
}
export function executiveView(s,t){
  if(t!==portfolioTenant)return {state:"holding-only",sources:[],sourceCount:0};
  try{
    const v=loadPortfolio(s),sources=v.records.filter(active).sort((a,b)=>a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
    return {state:"available",revision:v.revision,sources:sources.slice(0,100).map(r=>publicSource(r,v.revision)),sourceCount:sources.length,limited:sources.length>100};
  }catch{return {state:"source-unavailable",sources:[],sourceCount:0};}
}
export function executiveCycle(s,t,agent){
  const v=executiveView(s,t);
  const runs=s.list(t,"quantum-run").filter(r=>r.executiveEvidence).sort((a,b)=>b.at.localeCompare(a.at));
  return {state:"internal-executive-decision-review",sourceState:v.state,agent:agent.name,environment:s.environment,
    openDecisionCount:v.sourceCount,runCount:runs.length,summaryLimited:runs.length>20,
    decisions:runs.slice(0,20).map(r=>({runId:r.id,category:r.executiveEvidence.source.category,horizonMonths:r.executiveEvidence.horizonMonths,
      sourceCurrent:executiveEvidenceCurrent(s,t,r),eligibleCount:r.candidates.filter(c=>c.eligible).length,
      recommendation:r.recommendation,reviewComplete:!!s.get(t,"quantum-review",r.id)?.report})),
    budget:0,spendAuthorized:0,launchAuthorized:0,sent:0,published:0,handoffsQueued:0,
    basis:"Advisory portfolio decision support; no live accounting, approvals, purchasing or launch."};
}
