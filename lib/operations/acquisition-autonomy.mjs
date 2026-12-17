import { email, hash, text, id, OpsError } from "./csv.mjs";
import { tailoredInitial, recordReply, acquisitionCycle } from "./client-acquisition.mjs";
import { GmailAcquisitionAdapter } from "./acquisition-gmail.mjs";

const day = 86400000;
const fail = message => { throw new OpsError(409,message); };
const current = (store,t) => store.get(t,"acquisition-campaign","active");
const clean = (s,n) => text(s,n);
const normalized = s => String(s).trim().toLowerCase();
const knownOffers = p => p.services.split(/[,;\n]+/).map(normalized).filter(Boolean);
const stopStages = new Set(["won","lost","handoff"]);

export function saveCampaign(store,t,p,actor) {
  const profile = store.tenant(t), old = current(store,t);
  if (p.enabled === false) {
    if (old) {
      store.put(t,"acquisition-campaign","active",{...old,enabled:false,revision:old.revision+1});
      const schedule=store.get(t,"schedule","client-acquisition");
      if (old.managedSchedule&&schedule) store.put(t,"schedule",schedule.id,{...schedule,enabled:false});
    }
    store.audit(t,actor,"acquisition.campaign-disabled",t);
    return;
  }
  store.assertRunning(t);
  if (p.enabled !== true || p.authorized !== true || p.channel !== "gmail" ||
      !profile.mailbox || !profile.territory || !profile.services)
    fail("Explicit scoped campaign authorization and configured sender, territory and offers required.");
  if (!Array.isArray(p.offers) || !p.offers.length || p.offers.length>12 ||
      p.offers.some(x=>typeof x!=="string" || !knownOffers(profile).includes(normalized(x))))
    fail("Select only approved offers.");
  if (!Array.isArray(p.areas) || !p.areas.length || p.areas.length>16)
    fail("Confirm specific outreach areas within the company territory.");
  const areas=p.areas.map(x=>clean(x,100));
  if (!Number.isInteger(p.dailyLimit)||p.dailyLimit<1||p.dailyLimit>10||
      !Number.isInteger(p.totalLimit)||p.totalLimit<p.dailyLimit||p.totalLimit>50)
    fail("Campaign limit: 1–10 messages per UTC day and up to 50 total.");
  const until=Date.parse(p.endAt);
  if (!Number.isFinite(until)||until<=Date.now()||until>Date.now()+30*day)
    fail("Confirm an end date within 30 days.");
  const postalAddress=clean(p.postalAddress,300), credentialRef=id(p.credentialRef);
  if (postalAddress.length<12 || !store.get(t,"credential",credentialRef))
    fail("Confirm the business postal address and encrypted Gmail credential reference.");
  if (p.rulesVerified!==true) fail("Confirm current channel and outreach requirements.");
  const minutes=p.pollMinutes??30;
  if (!Number.isInteger(minutes)||minutes<15||minutes>60) fail("Poll interval must be 15–60 minutes.");
  const existingSchedule=store.get(t,"schedule","client-acquisition");
  const managedSchedule=old?.managedSchedule===true||!existingSchedule?.enabled;
  const config={
    id:"active",revision:(old?.revision||0)+1,enabled:true,channel:"gmail",
    sender:profile.mailbox,profileRevision:profile.revision,offers:p.offers.map(normalized),
    areas,postalAddress,credentialRef,dailyLimit:p.dailyLimit,totalLimit:p.totalLimit,
    startedAt:Date.now(),endAt:until,allowReviewedColdEmail:p.allowReviewedColdEmail===true,
    allowRoutineReplies:p.allowRoutineReplies===true,authorizedBy:actor,budget:0,managedSchedule,
  };
  store.put(t,"acquisition-campaign","active",config);
  if (managedSchedule) store.schedule(t,{agent:"client-acquisition",minutes,payload:{},enabled:true},actor);
  store.audit(t,actor,"acquisition.campaign-authorized",t);
}
export function activeCampaign(store,t) {
  const c=current(store,t), p=store.tenant(t);
  if (!c?.enabled || c.endAt<=Date.now() || c.profileRevision!==p.revision || c.sender!==p.mailbox ||
      store.globalStop() || p.paused || store.get(t,"agent","client-acquisition")?.paused ||
      store.get(t,"agent","client-acquisition")?.mode!=="autonomous") return null;
  return c;
}
export function monitoringCampaign(store,t) {
  const c=current(store,t), p=store.tenant(t);
  if (!c?.enabled || c.endAt+30*day<=Date.now() || c.profileRevision!==p.revision ||
      c.sender!==p.mailbox || store.globalStop() || p.paused ||
      store.get(t,"agent","client-acquisition")?.paused ||
      store.get(t,"agent","client-acquisition")?.mode!=="autonomous") return null;
  return c;
}
function leadEligible(store,t,l,c) {
  const e=store.get(t,"acquisition-evidence",l.id);
  if (!e || l.mergedInto || !l.email || e.contact!==l.email || stopStages.has(l.stage) ||
      !c.offers.includes(normalized(e.offer)) || !c.areas.some(a=>normalized(e.location).includes(normalized(a))) ||
      Date.now()-Date.parse(e.observedAt)>30*day || (!c.allowReviewedColdEmail && !l.optIn)) return false;
  for (const company of store.tenants()) {
    const k=company.id;
    if (store.get(k,"suppression",hash(l.email))) return false;
    for (const other of store.list(k,"lead")) {
      if (other.email!==l.email || (k===t && other.id===l.id) || other.mergedInto) continue;
      if (store.list(k,"conversation").some(x=>x.leadId===other.id) ||
          store.list(k,"acquisition-outbound").some(x=>x.leadId===other.id)) return false;
    }
  }
  return true;
}
export function autoQualify(store,t,c,l) {
  if (!leadEligible(store,t,l,c) || l.responded) return l;
  const reviewed=store.db.prepare("SELECT 1 FROM audit WHERE tenant=? AND type='lead.reviewed' AND ref=? LIMIT 1").get(t,l.id);
  if (l.stage==="captured" && !l.owner && !reviewed && Object.values(l.facts).every(x=>x===false)) {
    // No invented intent or potential: reviewed source + approved geography/fit.
    const facts={intent:false,local:true,fit:true,potential:false,quality:true};
    store.editLead(t,{...l,stage:"qualified",owner:"client-acquisition",facts},"client-acquisition");
    return store.lead(t,l.id);
  }
  return l;
}
function footer(c) {
  return "\n\nCommercial outreach from "+c.sender+".\n"+c.postalAddress+
    "\nTo stop all marketing emails from us, reply with 'unsubscribe'.";
}
function attempts(store,t) { return store.list(t,"acquisition-outbound"); }
function withinLimits(store,t,c) {
  const all=attempts(store,t);
  const today=new Date().toISOString().slice(0,10);
  // Count attempts (including uncertain/abandoned) across campaign revisions;
  // renewing a campaign cannot reset today's safety limit.
  const portfolio=store.tenants().reduce((count,company)=>count+
    attempts(store,company.id).filter(a=>new Date(a.at).toISOString().slice(0,10)===today).length,0);
  return portfolio<20 && all.filter(a=>a.at>=c.startedAt).length<c.totalLimit &&
    all.filter(a=>new Date(a.at).toISOString().slice(0,10)===today).length<c.dailyLimit;
}
function requireCurrent(store,t,c) {
  const next=activeCampaign(store,t);
  if (!next || next.revision!==c.revision) fail("Campaign authority is paused or changed.");
}
function key(t,l,kind) { return hash(t+"\0"+l.id+"\0"+kind); }
function reserve(store,t,c,l,msg,kind) {
  return store.tx(()=>{
    requireCurrent(store,t,c);
    const fresh=store.lead(t,l.id);
    if (!leadEligible(store,t,fresh,c)||!withinLimits(store,t,c)) return null;
    if (fresh.responded && !kind.startsWith("reply:")) return null;
    const k=key(t,fresh,kind);
    if (store.get(t,"acquisition-outbound",k)) return null;
    if (attempts(store,t).some(a=>a.leadId===l.id && ["reserved","uncertain"].includes(a.state))) return null;
    const mid="<nexus-"+k+"@"+c.sender.split("@")[1]+">";
    const record={id:k,leadId:fresh.id,kind,at:Date.now(),campaignRevision:c.revision,
      state:"reserved",messageId:mid,recipient:fresh.email,subject:msg.subject,
      bodyDigest:hash(msg.body),threadId:msg.threadId||null,inReplyTo:msg.inReplyTo||null};
    store.put(t,"acquisition-outbound",k,record);
    store.audit(t,"client-acquisition","acquisition.send-reserved",k);
    return record;
  });
}
function confirmed(store,t,r,receipt,c) {
  store.tx(()=>{
    const old=store.get(t,"acquisition-outbound",r.id);
    if (!old || !["reserved","uncertain"].includes(old.state)) return;
    store.put(t,"acquisition-outbound",r.id,{...old,state:"confirmed",providerId:receipt.id,
      threadId:receipt.threadId,confirmedAt:Date.now(),provenance:"gmail-api-receipt"});
    if (r.kind.startsWith("step:")) {
      const step=Number(r.kind.slice(5)), lead=store.lead(t,r.leadId);
      const stopped=lead.responded||store.suppressed(t,lead)||stopStages.has(lead.stage)||
        (!!r.threadId&&r.threadId!==receipt.threadId);
      store.put(t,"acquisition-thread",r.leadId,{leadId:r.leadId,step,state:stopped?"stopped":"confirmed",
        receiptId:r.id,at:Date.now(),nextAt:!stopped&&step<2?Date.now()+(step===0?4:6)*day:null,
        draft:null,threadId:receipt.threadId,messageId:r.messageId,subject:r.subject,
        provenance:"gmail-api-receipt"});
    }
    store.audit(t,"client-acquisition","acquisition.send-confirmed",r.id);
  });
}
function hold(store,t,r) {
  store.tx(()=>{
    const old=store.get(t,"acquisition-outbound",r.id);
    if (old?.state==="reserved") {
      store.put(t,"acquisition-outbound",r.id,{...old,state:"uncertain"});
      store.audit(t,"client-acquisition","acquisition.send-uncertain",r.id);
    }
  });
}
export function classifyReply(message) {
  if (!message.body) return "other";
  const first=message.body.split(/\n\s*>|\nOn .+wrote:|\n-{2,}\s*Original Message/i)[0].trim();
  if (/\b(unsubscribe|opt[ -]?out|remove me|stop (?:sending|emailing|contacting)|do not contact|don't contact)\b/i.test(first)) return "opt-out";
  if (/\b(not interested|no thanks|wrong (?:person|recipient))\b/i.test(first)) return "declined";
  if (message.autoSubmitted && message.autoSubmitted!=="no") return "other";
  if (/\b(price|quote|cost|rate|how much)\b/i.test(first)) return "price";
  // Only straightforward responses are eligible for routine auto-replies.
  if (first.length<=140 && /^(?:yes[,.! ]*|interested[.! ]*|yes[, ]+(?:i am|we are|we're) interested[.! ]*|(?:please )?send (?:me |us )?(?:more )?(?:info|information)[.! ]*)$/i.test(first)) return "interested";
  if (first.length<=140 && /^(?:not now|maybe later|contact (?:me|us) later|check back later)[.! ]*$/i.test(first)) return "later";
  return "other";
}
async function inbox(store,t,l,adapter,thread) {
  const list=await adapter.fromContact(l.email);
  if (list.length>5) fail("Contact conversation history needs review.");
  const messages=thread?.threadId?await adapter.thread(thread.threadId):[];
  const seen=new Set(messages.map(m=>m.id));
  for (const row of list) if (!seen.has(row.id)) {
    messages.push(await adapter.message(row.id)); seen.add(row.id);
  }
  const events=messages.filter(m=>!m.sent && (m.sender===l.email ||
    (thread?.threadId===m.threadId && /^(mailer-daemon|postmaster)@/i.test(m.sender))));
  events.sort((a,b)=>a.date-b.date);
  let latest=null;
  for (const m of events) {
    const bounce=/^(mailer-daemon|postmaster)@/i.test(m.sender);
    const disposition=bounce?"bounce":classifyReply(m);
    const event="gmail-"+m.id;
    const k=hash(l.id+"\0"+event);
    let result=store.get(t,"acquisition-reply",k);
    if (!result) result=store.tx(()=>recordReply(store,t,{leadId:l.id,event,message:m.body||"[Empty inbound message]",disposition},"gmail-inbox"));
    if (["opt-out","declined","bounce"].includes(disposition)) latest=null;
    else latest={m,event,result};
  }
  return {hasInbound:events.length>0,latest};
}
// A single bounded worker cycle uses one tenant's campaign and one recipient.
// The real adapter can never run in test; fixtures are injected only by tests.
export async function autonomousCycle(store,t,options={}) {
  const c=monitoringCampaign(store,t);
  if (!c) return {state:"campaign-inactive",sent:0};
  if (!options.adapter && (store.environment==="test" || process.env.NEXUS_ACQUISITION_LIVE!=="enabled"))
    return {state:"delivery-disabled",sent:0};
  const adapter=options.adapter ?? GmailAcquisitionAdapter.fromVault(store,t,c.credentialRef);
  if (await adapter.profile()!==c.sender) return {state:"sender-mismatch",sent:0};
  const check=()=>{if (monitoringCampaign(store,t)?.revision!==c.revision) fail("Inbox monitoring authority changed.");options.assertCurrent?.();};
  check();
  // Reconcile before further sends. Never blindly replay a reservation.
  const uncertain=attempts(store,t).find(a=>["reserved","uncertain"].includes(a.state));
  if (uncertain) {
    const receipt=await adapter.reconcile(uncertain.messageId,{from:c.sender,to:uncertain.recipient});
    if (receipt) confirmed(store,t,uncertain,receipt,c); else hold(store,t,uncertain);
    return {state:receipt?"reconciled":"uncertain-hold",sent:0};
  }
  const sending=!!activeCampaign(store,t);
  let candidates=store.list(t,"lead").filter(l=>sending?leadEligible(store,t,l,c):
    !!store.get(t,"acquisition-thread",l.id)?.threadId && !l.mergedInto);
  if (sending) candidates=store.tx(()=>candidates.map(l=>autoQualify(store,t,c,l)));
  candidates=candidates.filter(l=>l.owner&&l.score>=50);
  if (!candidates.length) return {state:"no-qualified-prospects",sent:0};
  // Rotate checked leads; due threads have priority, but every checked lead
  // persists its last check to prevent starving inbound monitoring.
  candidates.sort((a,b)=>(store.get(t,"acquisition-poll",a.id)?.at||0)-(store.get(t,"acquisition-poll",b.id)?.at||0));
  const l=candidates[0], thread=store.get(t,"acquisition-thread",l.id);
  check();
  const inbound=await inbox(store,t,l,adapter,thread);
  store.tx(()=>store.put(t,"acquisition-poll",l.id,{at:Date.now()}));
  check();
  const fresh=store.lead(t,l.id);
  if (!sending) return {state:"post-campaign-inbox-monitoring",sent:0};
  if (!leadEligible(store,t,fresh,c)) return {state:"suppressed-or-out-of-scope",sent:0};
  let msg,kind;
  if (inbound.hasInbound || fresh.responded) {
    const x=inbound.latest;
    // Require a confirmed agent-originated thread; arbitrary unrelated email
    // cannot trigger a routine response. Bound to one automatic reply per lead.
    if (!c.allowRoutineReplies||!thread?.threadId||!x||x.m.threadId!==thread.threadId||
        !["interested","later"].includes(x.result.disposition)||!x.result.replyDraft||
        !/^<[^<>\s]+@[^<>\s]+>$/.test(x.m.messageId) ||
        attempts(store,t).some(a=>a.leadId===l.id&&a.kind.startsWith("reply:")))
      return {state:"inbound-recorded-review",sent:0};
    kind="reply:"+x.event;
    msg={subject:thread.subject,body:x.result.replyDraft+footer(c),threadId:x.m.threadId,inReplyTo:x.m.messageId};
  } else if (!thread) {
    const existing=store.list(t,"conversation").find(x=>x.leadId===l.id);
    let draft=existing;
    if (!draft) draft=store.tx(()=>store.draft(t,l.id));
    const currentDraft=tailoredInitial(store,t,fresh,store.tenant(t));
    if (!currentDraft||draft.body!==currentDraft.body||draft.subject!==currentDraft.subject)
      return {state:"draft-review-required",sent:0};
    kind="step:0"; msg={subject:draft.subject,body:draft.body+footer(c)};
  } else if (thread.state==="confirmed"&&thread.provenance==="gmail-api-receipt"&&thread.step<2&&thread.nextAt<=Date.now()) {
    const result=store.tx(()=>acquisitionCycle(store,t));
    const d=result.followUpDrafts.find(f=>f.leadId===l.id);
    if (!d||!thread.threadId||!thread.messageId) return {state:"no-due-message",sent:0};
    kind="step:"+(thread.step+1); msg={subject:thread.subject,body:d.body+footer(c),threadId:thread.threadId,inReplyTo:thread.messageId};
  } else return {state:"monitoring",sent:0};
  if (!withinLimits(store,t,c)) return {state:"campaign-limit",sent:0};
  check();
  requireCurrent(store,t,c);
  const r=reserve(store,t,c,fresh,msg,kind);
  if (!r) return {state:"not-reserved",sent:0};
  try {
    check();
    const receipt=await adapter.send({...msg,to:fresh.email,from:c.sender,messageId:r.messageId});
    confirmed(store,t,r,receipt,c);
    return {state:"confirmed",sent:1};
  } catch {
    hold(store,t,r);
    return {state:"uncertain-hold",sent:0};
  }
}
