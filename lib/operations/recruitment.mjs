import { id,hash,OpsError } from "./csv.mjs";
import { effectiveAgent } from "./subagents.mjs";

export const recruitmentAgent=["recruitment","Recruitment Agent","Operations","summary"];
export const recruitmentSpecialists=Object.freeze({
  messenger:"Messenger Applicant Monitor",groups:"Group Response Monitor",
  intake:"Applicant Intake Coordinator",followup:"Interview & Follow-up Draft Coordinator",
});
const channels=new Set(["facebook-messenger","facebook-group"]);
const roles=new Set(["crew","supervisor","unknown"]),languages=new Set(["en","es","unknown"]);
const topics=new Set(["interest","availability","question","withdrawal","other"]);
const eventKind="recruitment-event",reviewKind="recruitment-review",draftKind="recruitment-draft";
const fail=(n,m)=>{throw new OpsError(n,m)};
function only(p,fields){if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).some(k=>!fields.includes(k)))fail(400,"Unexpected recruitment field. Do not store raw messages or personal details.");}
function exact(v,allowed,label){if(!allowed.has(v))fail(400,"Choose valid "+label+".");return v;}
function ref(v){return id(v);}
function time(v,now){if(typeof v!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(v))fail(400,"Use an exact timestamp with UTC offset.");const x=Date.parse(v);if(!Number.isFinite(x)||x>now+300000)fail(400,"Invalid or future observation timestamp.");return x;}
function available(store,t){store.assertRunning(t);const a=effectiveAgent(store,t,recruitmentAgent[0]);if(!a||a.paused)fail(403,"Recruitment Agent is unavailable.");}
function caseEvents(store,t,applicantKey){return store.list(t,eventKind).filter(e=>e.applicantKey===applicantKey).sort((a,b)=>b.receivedAt-a.receivedAt||b.id.localeCompare(a.id));}
// Controller-attested authorized source evidence. Opaque references only:
// no names, demographics, resumes, contact details or raw private messages.
export function recordRecruitmentEvent(store,t,p,actor,now=Date.now()){
  store.tenant(t);
  only(p,["op","tenant","channel","accountKey","sourceEventId","applicantKey","campaignId","planRevision","role","zone","language","topic","receivedAt","verified"]);
  if(p.verified!==true)fail(400,"Confirm authorized observation of this genuine inbound response.");
  const channel=exact(p.channel,channels,"source channel"),accountKey=ref(p.accountKey),sourceEventId=ref(p.sourceEventId),applicantKey=ref(p.applicantKey);
  const campaignId=p.campaignId?ref(p.campaignId).toLowerCase():null;
  if(campaignId){
    const plan=store.get(t,"campaign-manager-plan",campaignId);
    if(!plan||plan.objective!=="recruitment"||plan.status==="draft"||plan.revision!==p.planRevision)fail(409,"Refresh the current recruitment campaign revision or leave the response unlinked.");
    if(!["facebook","facebook-groups","facebook-messenger"].includes(plan.channel))fail(409,"Campaign channel does not match Facebook intake.");
  }else if(p.planRevision!==undefined&&p.planRevision!==null)fail(400,"Unlinked responses must not include a plan revision.");
  const evidence={channel,accountKey,sourceEventId,applicantKey,campaignId,planRevision:campaignId?p.planRevision:null,
    role:exact(p.role,roles,"role"),zone:p.zone?ref(p.zone):null,language:exact(p.language,languages,"language preference"),
    topic:exact(p.topic,topics,"inquiry topic"),receivedAt:time(p.receivedAt,now)};
  const key=hash([channel,accountKey,sourceEventId]),old=store.get(t,eventKind,key);
  if(old){if(old.evidenceDigest!==hash(evidence))fail(409,"This source event was already recorded with different evidence; reconcile manually.");return old;}
  if(store.list(t,eventKind).length>=5000)fail(413,"Recruitment response limit reached; review records.");
  const event={id:key,...evidence,evidenceDigest:hash(evidence),recordedAt:now,recordedBy:ref(actor)};
  store.put(t,eventKind,key,event);store.audit(t,actor,"recruitment.response-recorded",key);return event;
}
export function reviewRecruitmentEvent(store,t,p,actor,now=Date.now()){
  only(p,["op","tenant","eventId","confirm"]);
  if(p.confirm!==true)fail(400,"Confirm that you reviewed this inquiry, not a hiring decision.");
  const event=store.get(t,eventKind,ref(p.eventId));if(!event)fail(404,"Response not found.");
  const prior=store.get(t,reviewKind,event.id);if(prior)return prior;
  const review={id:event.id,reviewedAt:now,reviewedBy:ref(actor)};
  store.put(t,reviewKind,event.id,review);store.audit(t,actor,"recruitment.response-reviewed",event.id);return review;
}
const templates=Object.freeze({
  en:"Thank you for your interest in our cleaning team. If you would like to continue, please let us know your preferred work area and general availability privately. Our team will review the information and follow up.",
  es:"Gracias por su interés en nuestro equipo de limpieza. Si desea continuar, indíquenos en privado su zona de trabajo preferida y su disponibilidad general. Nuestro equipo revisará la información y le dará seguimiento.",
});
function draftState(store,t,event,events){
  if(events.some(e=>e.topic==="withdrawal"))return "withdrawal-hold";
  if(events[0]?.id!==event.id)return "newer-inquiry";
  if(!["interest","availability","question"].includes(event.topic))return "manual-review";
  if(!["en","es"].includes(event.language))return "language-review";
  const draft=store.get(t,draftKind,event.id);return draft?"prepared":"ready-for-draft";
}
export function prepareRecruitmentDraft(store,t,p,actor,now=Date.now()){
  only(p,["op","tenant","eventId","confirm"]);
  available(store,t);if(p.confirm!==true)fail(400,"Confirm preparation of this private draft only.");
  const event=store.get(t,eventKind,ref(p.eventId));if(!event)fail(404,"Response not found.");
  const state=draftState(store,t,event,caseEvents(store,t,event.applicantKey));
  if(state==="prepared")return store.get(t,draftKind,event.id);
  if(state!=="ready-for-draft")fail(409,"Draft held: "+state+".");
  // No automatic external delivery. A local draft is not an offer, interview
  // commitment, evaluation, or permission to message someone publicly.
  const draft={id:event.id,body:templates[event.language],language:event.language,state:"private-draft",createdAt:now,createdBy:ref(actor)};
  store.put(t,draftKind,event.id,draft);store.audit(t,actor,"recruitment.draft-prepared",event.id);return draft;
}
export function recruitmentView(store,t,now=Date.now()){
  store.tenant(t);
  const events=store.list(t,eventKind).sort((a,b)=>b.receivedAt-a.receivedAt||b.id.localeCompare(a.id));
  const cases=new Map();for(const e of events){if(!cases.has(e.applicantKey))cases.set(e.applicantKey,[]);cases.get(e.applicantKey).push(e);}
  const responses=events.map(e=>{
    const status=draftState(store,t,e,cases.get(e.applicantKey)),review=store.get(t,reviewKind,e.id);
    const stored=store.get(t,draftKind,e.id);
    return {...e,reviewed:!!review,status,draft:status==="prepared"?stored:null};
  });
  const counts={responses:responses.length,applicantReferences:cases.size,unreviewed:responses.filter(e=>!e.reviewed).length,
    messenger:responses.filter(e=>e.channel==="facebook-messenger").length,groups:responses.filter(e=>e.channel==="facebook-group").length,
    readyDrafts:responses.filter(e=>e.status==="ready-for-draft").length,prepared:responses.filter(e=>e.status==="prepared").length,
    withdrawals:[...cases.values()].filter(rows=>rows.some(e=>e.topic==="withdrawal")).length};
  return {state:"authorized-observation-only",at:now,counts,responses,budget:0,sent:0,decisionsMade:0,
    coverage:{messenger:"not-connected",groups:"not-connected",source:"Controller-attested evidence; no live polling, scraping or delivery adapter."}};
}
export function recruitmentCycle(store,t,agent,now=Date.now()){
  const v=recruitmentView(store,t,now);
  const all=v.responses,task=agent.taskKey||"root";
  const scoped=task==="messenger"?all.filter(e=>e.channel==="facebook-messenger"):task==="groups"?all.filter(e=>e.channel==="facebook-group"):all;
  const queue=scoped.filter(e=>!e.reviewed).map(e=>({id:e.id,channel:e.channel,topic:e.topic,status:e.status})).slice(0,100);
  return {state:v.state,environment:store.environment,agent:agent.name,task,counts:v.counts,queue:task==="followup"?[]:queue,
    readyDrafts:task==="followup"?all.filter(e=>e.status==="ready-for-draft").map(e=>e.id).slice(0,100):[],
    coverage:v.coverage,budget:0,sent:0,decisionsMade:0};
}
