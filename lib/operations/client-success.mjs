import { hash,id,text,OpsError } from "./csv.mjs";

export const successAgent=["client-success","Client Success & Retention","Operations","summary"];
const day=86400000;
const reject=(status,msg)=>{throw new OpsError(status,msg);};
const eventTypes=new Set(["onboarding-confirmed","service-completed","concern-opened","concern-resolved","renewal-due","client-ended"]);
export const specialists={
  welcome:{name:"Welcome Navigator",checklist:"Confirm scope, contact preference and next onboarding step. No unconfirmed start dates."},
  checkin:{name:"Experience Steward",checklist:"Verify the recorded service; invite honest feedback and route operational issues. No review gating."},
  concern:{name:"Service Recovery Sentinel",checklist:"Review the concern, assign an internal owner and escalate urgency. No refund or unapproved promise."},
  renewal:{name:"Renewal Compass",checklist:"Review the actual renewal date, agreement and preferences. No automatic renewal, price or discount promise."},
};
function time(s,label){const n=typeof s==="string"?Date.parse(s):NaN;if(!Number.isFinite(n))reject(400,"Provide a valid "+label+".");return n;}
const active=l=>l&&!l.mergedInto&&l.stage==="won";
const eventsFor=(store,t,l)=>store.list(t,"success-event").filter(e=>e.leadId===l).sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));
const isEnded=events=>events.some(e=>e.type==="client-ended");
function contactAllowed(store,t,l){return !!(active(l)&&l.optIn===true&&l.email&&!store.tenants().some(p=>store.get(p.id,"suppression",hash(l.email))));}

// An authenticated operator attests lifecycle facts. This is not a verified Service Pro service receipt.
export function recordSuccessEvent(store,t,p,actor,now=Date.now()){
  const lead=store.lead(t,p.leadId),eventId=id(p.eventId),type=p.type;
  if(!eventTypes.has(type))reject(400,"Choose a supported client lifecycle event.");
  const reference=text(p.reference,120),note=text(p.note??"",800,true),at=time(p.occurredAt,"event time");
  if(at>now+60000)reject(400,"Record events only after they occur.");
  const dueAt=type==="renewal-due"?time(p.dueAt,"confirmed renewal date"):null;
  if(dueAt!==null&&dueAt<at)reject(400,"The renewal date cannot precede its recorded event.");
  const key=hash([lead.id,eventId]),input={leadId:lead.id,eventId,type,reference,note,at,dueAt};
  const old=store.get(t,"success-event",key);
  if(old){if(old.digest!==hash(input))reject(409,"Event identity already belongs to different evidence.");return old;}
  if(!active(lead))reject(409,"Client success events require an operator-confirmed won prospect.");
  const events=eventsFor(store,t,lead.id);
  if(isEnded(events))reject(409,"This client lifecycle is closed.");
  if(events.some(e=>e.type===type&&e.reference===reference))reject(409,"This evidence reference was already recorded.");
  if(type==="onboarding-confirmed"&&events.some(e=>e.type===type))reject(409,"Onboarding is already confirmed.");
  if(type==="concern-resolved"&&!events.some(e=>e.type==="concern-opened"&&e.reference===reference&&e.at<=at))reject(409,"Match an existing documented concern before resolving it.");
  const record={id:key,...input,digest:hash(input),source:"controller-attested",recordedAt:now};
  store.put(t,"success-event",key,record);store.audit(t,actor,"success.event-recorded",key);return record;
}
function desired(store,t){
  const out=[];
  const task=(l,type,source,dueAt)=>out.push({id:hash([l.id,type,source]),leadId:l.id,type,source,dueAt});
  for(const l of store.list(t,"lead").filter(active)){
    const events=eventsFor(store,t,l.id);
    if(isEnded(events))continue;
    if(!events.some(e=>e.type==="onboarding-confirmed"))task(l,"welcome","won",Date.parse(l.updatedAt));
    const unresolved=events.filter(e=>e.type==="concern-opened"&&!events.some(r=>r.type==="concern-resolved"&&r.reference===e.reference));
    for(const e of unresolved)task(l,"concern",e.id,e.at);
    // Open concerns pause routine outreach, but never erase internal recovery work.
    if(contactAllowed(store,t,l)&&!unresolved.length){
      for(const e of events.filter(e=>e.type==="service-completed"))task(l,"checkin",e.id,e.at+2*day);
      for(const e of events.filter(e=>e.type==="renewal-due"))task(l,"renewal",e.id,Math.max(e.at,e.dueAt-30*day));
    }
  }
  return out;
}
export function neededSpecialists(store,t,now=Date.now()){
  const old=new Map(store.list(t,"success-task").map(a=>[a.id,a]));
  return [...new Set(desired(store,t).filter(a=>a.dueAt<=now&&(!old.has(a.id)||old.get(a.id).state==="cancelled"||(old.get(a.id).state!=="completed"&&!old.get(a.id).reviewedBy))).map(a=>a.type))];
}
function closure(store,t,a){
  const events=eventsFor(store,t,a.leadId);
  if(a.type==="welcome"&&events.some(e=>e.type==="onboarding-confirmed"))return "Onboarding confirmation recorded.";
  if(a.type==="concern"){
    const source=events.find(e=>e.id===a.source);
    if(source&&events.some(e=>e.type==="concern-resolved"&&e.reference===source.reference))return "Concern resolution recorded.";
  }
  return null;
}
export function successCycle(store,t,agent,now=Date.now()){
  store.assertRunning(t);
  const scope=agent.parentId?(agent.parentId==="client-success"&&Object.hasOwn(specialists,agent.taskKey)?agent.taskKey:"none"):null;
  const wanted=desired(store,t).filter(a=>!scope||a.type===scope),ids=new Set(wanted.map(a=>a.id)),old=store.list(t,"success-task").filter(a=>!scope||a.type===scope),byId=new Map(old.map(a=>[a.id,a]));
  for(const a of old)if(a.state==="open"&&!ids.has(a.id)){
    const confirmed=closure(store,t,a);
    store.put(t,"success-task",a.id,{...a,state:confirmed?"completed":"cancelled",revision:a.revision+1,
      ...(confirmed?{completedAt:now}:{}),reason:confirmed||"Client status, concern, contact permission or evidence changed."});
    store.audit(t,agent.id,confirmed?"success.task-completed":"success.task-cancelled",a.id);
  }
  for(const a of wanted){
    const before=byId.get(a.id);
    if(before?.state==="completed")continue;
    let next=before??{...a,state:"open",revision:0,createdAt:now,reviewedBy:null,reason:"Evidence-based internal action; no contact sent."};
    if(before?.state==="cancelled")next={...before,state:"open",reviewedBy:null,revision:before.revision+1,reason:"Evidence is actionable again; review current client status."};
    if(agent.parentId&&agent.taskKey===a.type&&a.dueAt<=now&&!next.reviewedBy){
      next={...next,reviewedBy:agent.name,reviewedAt:now,checklist:specialists[a.type].checklist,revision:next.revision+1};
      store.audit(t,agent.id,"success.task-reviewed",a.id);
    }
    if(next!==before){store.put(t,"success-task",a.id,next);if(!before)store.audit(t,agent.id,"success.task-created",a.id);}
  }
  const view=successView(store,t,now);
  return {state:"internal-worklist",environment:store.environment,at:now,agent:agent.name,counts:view.counts,budget:0,sent:0,destination:"NEXUS internal client success worklist"};
}
export function completeSuccessTask(store,t,p,actor,now=Date.now()){
  const a=store.get(t,"success-task",id(p.id));
  if(!a||a.state!=="open"||p.revision!==a.revision)reject(409,"Task changed or is no longer open. Refresh the worklist.");
  if(!desired(store,t).some(x=>x.id===a.id))reject(409,"Task is no longer applicable; refresh the worklist.");
  if(a.type==="concern"||a.type==="welcome")reject(409,"Record the corresponding lifecycle confirmation instead.");
  if(a.dueAt>now)reject(409,"This action is not yet due.");
  const note=text(p.note,800);
  const next={...a,state:"completed",completedAt:now,completionNote:note,revision:a.revision+1,reason:"Controller confirmed internal review; no external delivery receipt."};
  store.put(t,"success-task",a.id,next);store.audit(t,actor,"success.task-completed",a.id);return next;
}
function draft(store,t,l,a){
  if(!contactAllowed(store,t,l)||a.state!=="open"||a.type==="concern")return null;
  const events=eventsFor(store,t,l.id);
  if(events.some(e=>e.type==="concern-opened"&&!events.some(r=>r.type==="concern-resolved"&&r.reference===e.reference)))return null;
  const brand=store.tenant(t).name,greeting="Hello "+l.name+",\n\n",signature="\n\n"+brand;
  if(a.type==="welcome")return greeting+"Thank you for choosing "+brand+". We'd like to confirm your service preferences and the next onboarding step. What is the best way to coordinate with you?"+signature;
  if(a.type==="checkin")return greeting+"I'm checking in following the service recorded as completed for your account. How did everything go, and is there anything we should address?"+signature;
  if(a.type==="renewal")return greeting+"We would like to discuss your upcoming service renewal. Would you be available to review your current arrangement and preferences?"+signature;
  return null;
}
export function successView(store,t,now=Date.now()){
  const wanted=new Set(desired(store,t).map(a=>a.id)),leads=store.list(t,"lead"),byId=new Map(leads.map(l=>[l.id,l]));
  const cases=leads.filter(active).filter(l=>!isEnded(eventsFor(store,t,l.id))).map(l=>({id:l.id,name:l.name,contactAllowed:contactAllowed(store,t,l)}));
  const tasks=store.list(t,"success-task").map(a=>{
    const l=byId.get(a.leadId),state=a.state==="open"&&!wanted.has(a.id)?"stale":a.state;
    const visible={...a,state,client:l?.name||"Consolidated client",due:a.dueAt<=now};
    return {...visible,draft:state==="open"&&visible.due?draft(store,t,l,visible):null};
  }).sort((a,b)=>(a.type==="concern"?-1:0)-(b.type==="concern"?-1:0)||a.dueAt-b.dueAt);
  return {cases,tasks,events:store.list(t,"success-event"),counts:{clients:cases.length,open:tasks.filter(a=>a.state==="open").length,
    due:tasks.filter(a=>a.state==="open"&&a.due).length,concerns:tasks.filter(a=>a.state==="open"&&a.type==="concern").length,
    completed:tasks.filter(a=>a.state==="completed").length},budget:0,mode:"Internal worklist; confirmation and draft review only"};
}
