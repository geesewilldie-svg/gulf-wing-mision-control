import { OpsError,date,id,text,hash } from "./csv.mjs";
import { effectiveAgent } from "./subagents.mjs";
import { complianceView } from "./campaign-compliance.mjs";
import { businessQuantumView } from "./quantum-business.mjs";
import { performanceView } from "./performance-analyst.mjs";
import { contentView } from "./content-marketing.mjs";
import { groupResearchView } from "./group-research.mjs";

export const managerAgent=["campaign-manager","Campaign Manager","Sales & Client Acquisition","summary"];
export const managerSpecialists=Object.freeze({
  planning:"Campaign Planning Coordinator",
  scheduling:"Schedule & Duplicate Guard",
  handoffs:"Agent Handoff Coordinator",
  reporting:"Executive Campaign Reporting Analyst",
});
export const managerPeers=Object.freeze(["client-acquisition","client-success","campaign-compliance","performance-analyst","group-research","content-marketing"]);
const day=86400000,planKind="campaign-manager-plan",receiptKind="campaign-manager-handoff";
const objectives=new Set(["acquisition","retention","recruitment","community"]);
const states=new Set(["draft","reviewed","paused","archived"]);
const fail=(status,message)=>{throw new OpsError(status,message);};
function only(p,fields){
  if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).some(k=>!fields.includes(k)))fail(400,"Unexpected campaign manager input.");
}
function key(v){return id(v).toLowerCase();}
function instant(v){
  if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{3})?)?(?:Z|[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00)$/.test(v))fail(400,"Use an exact ISO timestamp with a UTC offset.");
  date(v.slice(0,10));
  const n=Date.parse(v);
  if(!Number.isFinite(n))fail(400,"Invalid campaign timestamp.");
  return n;
}
function overlap(a,b){return a.start<b.end&&b.start<a.end;}
function sameScope(a,b){return a.channel===b.channel&&a.audienceKey===b.audienceKey&&a.offerKey===b.offerKey;}
function target(v){
  if(v===undefined||v===null)return null;
  if(!Number.isSafeInteger(v)||v<0||v>1000000)fail(400,"Goal counts must be nonnegative integers or null.");
  return v;
}
function planEvidence(p){const {revision,updatedAt,updatedBy,createdAt,...rest}=p;return hash(rest);}

// One plan per distinct scope and time window, across the portfolio. Report
// collisions generically so a tenant view never discloses another tenant's plan.
export function saveManagerPlan(store,t,p,actor,now=Date.now()){
  store.tenant(t);
  only(p,["op","tenant","id","revision","title","objective","channel","audienceKey","offerKey","startAt","endAt","status","goalLeads","goalWins","draftIds"]);
  const planId=key(p.id),old=store.get(t,planKind,planId),objective=p.objective,status=p.status;
  if(!objectives.has(objective)||!states.has(status))fail(400,"Choose a valid objective and internal plan state.");
  const start=instant(p.startAt),end=instant(p.endAt);
  if(end<=start||end-start>366*day)fail(400,"The end must follow the start by at most 366 days.");
  const goalLeads=target(p.goalLeads),goalWins=target(p.goalWins);
  if(goalWins!==null&&goalLeads!==null&&goalWins>goalLeads)fail(400,"Goal wins cannot exceed the same cohort's lead goal.");
  const drafts=p.draftIds??[];
  if(!Array.isArray(drafts)||drafts.length>100||new Set(drafts).size!==drafts.length)fail(400,"Provide distinct campaign compliance draft identifiers (up to 100).");
  const draftIds=drafts.map(v=>id(v)).sort();
  for(const d of draftIds){
    const draft=store.get(t,"compliance-draft",d);
    if(!draft||draft.archived)fail(409,"Linked draft must be an active compliance draft in this company.");
  }
  const record={id:planId,title:text(p.title,160),objective,channel:key(p.channel),audienceKey:key(p.audienceKey),offerKey:key(p.offerKey),
    start,end,status,goalLeads,goalWins,draftIds,revision:(old?.revision??0)+1,createdAt:old?.createdAt??now,updatedAt:now,updatedBy:text(actor,100)};
  if(old&&planEvidence(record)===planEvidence(old))return old;
  if(!Number.isSafeInteger(p.revision)||p.revision!==(old?.revision??0))fail(409,"Refresh the campaign plan revision before editing.");
  if(old?.status==="archived")fail(409,"Archived campaign plans are immutable.");
  // Drafts and paused plans can reserve the same scope; only reviewed plans
  // can enter the internal execution calendar, and they must not collide.
  if(record.status==="reviewed"){
    for(const company of store.tenants())for(const peer of store.list(company.id,planKind)){
      if(company.id===t&&peer.id===planId||peer.status!=="reviewed")continue;
      if(overlap(record,peer)&&(sameScope(record,peer)||company.id===t&&peer.draftIds.some(d=>draftIds.includes(d))))
        fail(409,"Overlapping reviewed campaign scope or draft reservation; reconcile the portfolio calendar before reviewing this plan.");
    }
  }
  if(!old&&store.list(t,planKind).length>=250)fail(413,"Campaign plan limit reached; review retained plans.");
  store.put(t,planKind,planId,record);
  store.audit(t,actor,"campaign-manager.plan-saved",planId);
  return record;
}
function windowState(p,now){
  if(p.status!=="reviewed")return p.status;
  return now<p.start?"upcoming":now<p.end?"in-window":"ended";
}
function phases(p){
  const tasks=[{phase:"compliance",agent:"campaign-compliance",due:p.start-day,until:p.end,mode:"internal-summary"}];
  if(["facebook","facebook-groups"].includes(p.channel))tasks.unshift({phase:"group-research",agent:"group-research",due:p.start-2*day,until:p.end,mode:"internal-summary"});
  if(["facebook","facebook-groups"].includes(p.channel)) tasks.splice(1,0,{phase:"content-marketing",agent:"content-marketing",due:p.start-day,until:p.end,mode:"internal-summary"});
  if(p.objective==="retention")tasks.push({phase:"retention",agent:"client-success",due:p.start,until:p.end,mode:"internal-summary"});
  if(p.objective==="acquisition")tasks.push({phase:"acquisition",agent:"client-acquisition",due:p.start,until:p.end,mode:"manual-review"});
  if(p.objective==="recruitment")tasks.push({phase:"recruitment",agent:null,due:p.start,until:p.end,mode:"manual-review"});
  if(p.objective==="community")tasks.push({phase:"community",agent:null,due:p.start,until:p.end,mode:"manual-review"});
  tasks.push({phase:"performance",agent:"performance-analyst",due:p.end,until:null,mode:"internal-summary"});
  return tasks;
}
function handoffKey(p,phase){return hash([p.id,p.revision,phase]);}
function peerState(store,t,agent){
  if(!agent)return "manual";
  const a=effectiveAgent(store,t,agent);
  if(!a)return "unregistered";
  if(a.paused||store.tenant(t).paused||store.globalStop())return "paused";
  return a.mode;
}
function handoffView(store,t,p,task,now){
  const receipt=store.get(t,receiptKind,handoffKey(p,task.phase));
  let jobState=null;
  if(receipt){try{jobState=store.job(t,receipt.jobId).state;}catch{jobState="unavailable";}}
  const policy=peerState(store,t,task.agent);
  const researchBrief=task.phase==="group-research"?store.get(t,"group-research-brief",p.id):null;
  const contentBrief=task.phase==="content-marketing"?store.get(t,"content-marketing-brief",p.id):null;
  const currentResearch=task.phase==="content-marketing"?store.get(t,"group-research-brief",p.id):null;
  let state=p.status!=="reviewed"?"plan-not-reviewed":
    receipt?"handoff-recorded":task.phase==="content-marketing"&&(contentBrief?.planRevision!==p.revision||contentBrief?.researchRevision!==currentResearch?.revision)?"brief-required":task.phase==="group-research"&&researchBrief?.planRevision!==p.revision?"brief-required":now<task.due?"not-due":
    task.until!==null&&now>=task.until?"window-closed":
    task.mode==="manual-review"?"controller-review":policy==="paused"||policy==="unregistered"?"peer-unavailable":"ready-for-controller";
  return {...task,state,policy,receipt:receipt?{jobId:receipt.jobId,reused:receipt.reused,queuedAt:receipt.queuedAt,jobState}:null};
}
export function managerView(store,t,now=Date.now(),researchView=null,marketingView=null){
  store.tenant(t);
  const cv=complianceView(store,t,now),pv=performanceView(store,t,now),rv=researchView??groupResearchView(store,t,now),mv=marketingView??contentView(store,t,now,rv);
  const plans=store.list(t,planKind).sort((a,b)=>a.start-b.start||a.id.localeCompare(b.id));
  const views=plans.map(p=>{
    const linked=p.draftIds.map(d=>cv.drafts.find(x=>x.id===d));
    const missing=linked.filter(x=>!x).length,ready=linked.filter(x=>x?.state==="ready-for-human-review").length;
    const held=linked.filter(x=>x?.state==="held").length,archived=linked.filter(x=>x?.state==="archived").length;
    // Campaign performance uses only a stable plan ID and the same channel,
    // not an unverified name match or cross-company records. Whole periods
    // must be inside the exact plan window.
    const observed=pv.campaigns.filter(r=>r.campaignId.toLowerCase()===p.id&&r.channel.toLowerCase()===p.channel&&r.start>=p.start&&r.end<=p.end);
    const taskViews=phases(p).map(task=>handoffView(store,t,p,task,now));
    const full=observed.length===1&&observed[0].start===p.start&&observed[0].end===p.end?observed[0]:null;
    const goalProgress={leads:full?.leads??null,wins:full?.won??null,basis:full?"One matched full-window observation; no cross-account aggregation.":"Unknown: requires one unambiguous full-window observation."};
    const brief=rv.briefs.find(b=>b.campaignId===p.id);
    const research=brief?{scope:brief.scope,counts:brief.counts}:["facebook","facebook-groups"].includes(p.channel)?{scope:"brief-required",counts:null}:null;
    const content=mv.briefs.find(b=>b.campaignId===p.id);
    const marketing=content?{scope:content.scope,counts:content.counts}:["facebook","facebook-groups"].includes(p.channel)?{scope:"brief-required",counts:null}:null;
    const warnings=[];
    if(!p.draftIds.length)warnings.push("No linked draft; compliance review must establish current destination and permission.");
    else if(missing||held||archived)warnings.push("Linked compliance evidence is held, archived or missing; do not treat the campaign as cleared.");
    if(!observed.length)warnings.push("No matching evidence-backed performance periods; results and revenue are unknown.");
    if(p.status==="reviewed")warnings.push("Internal calendar review is not permission to send, publish, buy ads or enable an acquisition campaign.");
    const evidence={linkedDrafts:p.draftIds.length,ready,held,missing,archived,performancePeriods:observed.length};
    const performance=observed.slice(0,20).map(r=>({observationId:r.id,start:r.start,end:r.end,reported:{leads:r.leads,won:r.won,revenueCents:r.revenueCents,spendCents:r.spendCents},metrics:r.metrics,recommendations:r.recommendations}));
    return {...p,window:windowState(p,now),tasks:taskViews,evidence,performance,goalProgress,research,marketing,warnings,quantumBusiness:businessQuantumView(store,t,observed)};
  });
  return {at:now,state:"internal-campaign-coordination",plans:views,
    counts:{total:views.length,draft:views.filter(p=>p.status==="draft").length,upcoming:views.filter(p=>p.window==="upcoming").length,
      inWindow:views.filter(p=>p.window==="in-window").length,ended:views.filter(p=>p.window==="ended").length,
      paused:views.filter(p=>p.status==="paused").length,archived:views.filter(p=>p.status==="archived").length,
      dueHandoffs:views.flatMap(p=>p.tasks).filter(x=>x.state==="ready-for-controller").length,
      manualReviews:views.flatMap(p=>p.tasks).filter(x=>x.state==="controller-review").length},
    peerPolicies:managerPeers.map(agent=>({agent,policy:peerState(store,t,agent)})),
    budget:0,sendAuthorized:0,spendAuthorized:0};
}

// Authenticated Controller command only. The manager and its autonomous
// child jobs cannot execute this command themselves. Reuse unfinished peer
// summary work; a handoff never changes peer policies or supplies permission.
export function queueManagerHandoff(store,t,p,actor,now=Date.now()){
  only(p,["op","tenant","id","revision","phase","confirm"]);
  store.assertRunning(t);
  const manager=effectiveAgent(store,t,managerAgent[0]);
  if(!manager||manager.paused)fail(403,"Campaign Manager is not available.");
  if(p.confirm!==true)fail(400,"Explicit Controller confirmation is required for an internal handoff.");
  const plan=store.get(t,planKind,key(p.id));
  if(!plan||plan.revision!==p.revision||plan.status!=="reviewed")fail(409,"Review the current campaign revision first.");
  const task=phases(plan).find(x=>x.phase===p.phase);
  if(!task||task.mode!=="internal-summary"||!["campaign-compliance","client-success","performance-analyst","group-research","content-marketing"].includes(task.agent))
    fail(403,"This handoff is manual-only or not allowlisted. No acquisition or external authorization is granted.");
  if(task.phase==="group-research"&&store.get(t,"group-research-brief",plan.id)?.planRevision!==plan.revision)fail(409,"Save a group research brief for the current campaign revision first.");
  if(task.phase==="content-marketing"&&contentView(store,t,now).briefs.find(b=>b.campaignId===plan.id)?.scope!=="current")fail(409,"Save a current content brief first.");
  const receiptId=handoffKey(plan,task.phase),prior=store.get(t,receiptKind,receiptId);
  if(prior)return prior;
  if(now<task.due||task.until!==null&&now>=task.until)fail(409,"Handoff is not due or its review window has closed.");
  const policy=peerState(store,t,task.agent);
  if(policy==="paused"||policy==="unregistered")fail(403,"Peer is unavailable; review its permissions independently.");
  if(store.policy(t,task.agent,"summary",{}).state==="blocked")fail(403,"The peer\u0027s ordinary policy blocked the handoff.");
  const existing=store.db.prepare("SELECT id FROM jobs WHERE tenant=? AND agent=? AND action='summary' AND state IN ('queued','running','approval') ORDER BY created,id LIMIT 1").get(t,task.agent);
  const job=existing?store.job(t,existing.id):store.enqueue(t,task.agent,"summary",{},"campaign-manager:"+receiptId,actor);
  if(job.state==="blocked")fail(403,"The peer's ordinary policy blocked the job.");
  const receipt={id:receiptId,planId:plan.id,revision:plan.revision,phase:task.phase,agent:task.agent,jobId:job.id,reused:!!existing,queuedAt:now};
  store.put(t,receiptKind,receiptId,receipt);
  store.audit(t,actor,"campaign-manager.handoff-recorded",receiptId);
  return receipt;
}

export function managerCycle(store,t,agent,now=Date.now()){
  const v=managerView(store,t,now);
  const rows=v.plans.slice(0,50).map(p=>({id:p.id,title:p.title,objective:p.objective,channel:p.channel,start:p.start,end:p.end,window:p.window,
    goalLeads:p.goalLeads,goalWins:p.goalWins,goalProgress:p.goalProgress,revision:p.revision,tasks:p.tasks,evidence:p.evidence,performance:p.performance,quantumBusiness:p.quantumBusiness,research:p.research,marketing:p.marketing,warnings:p.warnings}));
  let section={};
  switch(agent.parentId?(agent.parentId===managerAgent[0]?agent.taskKey:"unrecognized"):"root"){
    case "root":section={counts:v.counts,plans:rows,peerPolicies:v.peerPolicies};break;
    case "planning":section={plans:rows.map(({id,title,objective,start,end,window,goalLeads,goalWins,warnings,quantumBusiness})=>({id,title,objective,start,end,window,goalLeads,goalWins,warnings,quantumBusiness}))};break;
    case "scheduling":section={counts:v.counts,plans:rows.map(({id,start,end,window,tasks})=>({id,start,end,window,tasks:tasks.map(({phase,due,until,state})=>({phase,due,until,state}))}))};break;
    case "handoffs":section={peerPolicies:v.peerPolicies,plans:rows.map(({id,revision,tasks})=>({id,revision,tasks}))};break;
    case "reporting":section={counts:v.counts,plans:rows.map(({id,goalLeads,goalWins,goalProgress,evidence,performance,research,warnings,quantumBusiness})=>({id,goalLeads,goalWins,goalProgress,evidence,performance,research,warnings,quantumBusiness}))};break;
    default:section={warning:"Unrecognized specialist scope; no campaign details returned."};
  }
  return {state:v.state,at:now,agent:agent.name,environment:store.environment,planCount:v.plans.length,summaryLimited:v.plans.length>50,
    ...section,budget:0,sent:0,published:0,spendAuthorized:0,handoffsQueued:0};
}
