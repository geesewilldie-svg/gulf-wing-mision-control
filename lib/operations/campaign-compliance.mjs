import { hash,id,text,normalize,OpsError } from "./csv.mjs";

export const complianceAgent=["campaign-compliance","Campaign Compliance","Operations","summary"];
export const complianceSpecialists={rules:"Group Rule Sentinel",duplicates:"Duplicate Guard",permission:"Contact Permission Steward",claims:"Claim Integrity Reviewer"};
const hour=3600000,day=24*hour,ruleTTL=7*day,historyTTL=day;
const fail=(status,message)=>{throw new OpsError(status,message);};
const intents=new Set(["service","recruitment","community"]),states=new Set(["published","pending","uncertain","removed","declined"]);
const allowedHosts=new Set(["facebook.com","www.facebook.com","m.facebook.com"]);
function fbURL(raw){let u;try{u=new URL(text(raw,900));}catch{fail(400,"Use an exact Facebook group URL.");}if(u.protocol!=="https:"||!allowedHosts.has(u.hostname)||u.username||u.password||u.port)fail(400,"Use an exact Facebook group URL.");return u;}
export function groupTarget(raw){const u=fbURL(raw),m=/^\/groups\/([a-z0-9._-]{1,100})\/?$/i.exec(u.pathname);if(!m||u.search||u.hash)fail(400,"Use only the Facebook group root URL.");return "https://www.facebook.com/groups/"+m[1].toLowerCase()+"/";}
function postReference(raw,target){const u=fbURL(raw),g=groupTarget(target),m=/^\/groups\/([a-z0-9._-]{1,100})\/(?:posts|permalink)\/(\d+)\/?$/i.exec(u.pathname);if(!m||"https://www.facebook.com/groups/"+m[1].toLowerCase()+"/"!==g)fail(400,"Use a matching verified group post permalink.");return g+"permalink/"+m[2]+"/";}
function at(raw,now,label){const v=typeof raw==="string"?Date.parse(raw):NaN;if(!Number.isFinite(v)||v>now+60000)fail(400,"Provide a valid observed "+label+" (not a future time).");return v;}
const targetId=target=>hash(target);
const digestBody=body=>hash(normalize(body));
export function saveGroupRule(store,t,p,actor,now=Date.now()){
  const target=groupTarget(p.target),key=targetId(target),old=store.get(t,"compliance-rule",key);
  if(p.verified!==true||!["confirmed","pending","not-member","unknown"].includes(p.membership)||!["allowed","prohibited","approval-required","unknown"].includes(p.permission))fail(400,"Confirm the actual group evidence and membership/permission states.");
  if((old?.revision??0)!==p.revision)fail(409,"Group evidence changed; reload.");
  const observedAt=at(p.observedAt,now,"rule time");if(old&&observedAt<old.observedAt)fail(409,"Older evidence cannot replace newer evidence.");
  const historyCheckedAt=p.historyCheckedAt?at(p.historyCheckedAt,now,"history check time"):null;
  if(!Array.isArray(p.intents)||p.intents.some(v=>!intents.has(v))||new Set(p.intents).size!==p.intents.length)fail(400,"Choose exact permitted campaign intents.");
  if(p.permission==="allowed"&&(!p.intents.length||!Number.isInteger(p.minimumHours)||p.minimumHours<1||p.minimumHours>2160))fail(400,"Record permitted intents and actual minimum post interval.");
  const days=p.days??[];if(!Array.isArray(days)||days.some(v=>!Number.isInteger(v)||v<0||v>6)||new Set(days).size!==days.length)fail(400,"Choose valid allowed weekdays.");
  const record={id:key,target,group:text(p.group,180),membership:p.membership,permission:p.permission,intents:p.intents,minimumHours:p.permission==="allowed"?Math.max(24,p.minimumHours):null,days,
    observedAt,historyCheckedAt,historyConfirmed:p.historyConfirmed===true,account:text(p.account,160),evidence:text(p.evidence,600),revision:(old?.revision??0)+1,source:"controller-attested"};
  store.put(t,"compliance-rule",key,record);store.audit(t,actor,"compliance.rule-recorded",key);return record;
}
export function saveComplianceDraft(store,t,p,actor){
  const key=id(p.id),old=store.get(t,"compliance-draft",key),kind=p.kind??"group";
  if(old&&p.revision!==old.revision)fail(409,"Draft changed; reload.");
  if(!old&&p.revision!==0)fail(409,"Draft does not exist.");
  if(!["group","contact"].includes(kind)||!intents.has(p.intent))fail(400,"Choose a supported campaign type and intent.");
  let target=null,leadId=null,channel=null;
  if(kind==="group")target=groupTarget(p.target);
  else{leadId=store.lead(t,id(p.leadId)).id;channel=p.channel;if(!["business-email","facebook-messenger"].includes(channel))fail(400,"Choose a supported contact channel.");}
  const body=text(p.body,10000),claimsConfirmed=p.claimsConfirmed===true,account=text(p.account,160),
    claimsRef=claimsConfirmed?text(p.claimsRef,500):"";
  if(old&&(old.kind!==kind||old.target!==target||old.leadId!==leadId||old.account!==account))fail(409,"Use a new draft for a different destination or sender.");
  const record={id:key,kind,target,group:text(p.group??"",180,true),leadId,channel,intent:p.intent,account,body,bodyHash:digestBody(body),claimsConfirmed,claimsRef,
    planned:text(p.planned??"",100,true),archived:p.archived===true,source:old?.source||"controller",revision:(old?.revision??0)+1};
  store.put(t,"compliance-draft",key,record);store.audit(t,actor,"compliance.draft-recorded",key);return record;
}
export function recordHistory(store,t,p,actor,now=Date.now()){
  const target=groupTarget(p.target),status=p.status;if(!states.has(status))fail(400,"Choose a verified outcome or uncertain hold.");
  if(p.verified!==true)fail(400,"Confirm this recorded outcome is supported by actual evidence, or mark it uncertain.");
  const observedAt=at(p.observedAt,now,"history time"),reference=p.postUrl?postReference(p.postUrl,target):text(p.reference,180);
  if(["published","pending"].includes(status)&&!p.postUrl)fail(400,"Published or pending outcome requires a matching post permalink.");
  const key=hash([target,reference]),old=store.get(t,"compliance-history",key),body=text(p.body??"",10000,true);
  if(old&&observedAt<old.observedAt)fail(409,"Older outcome cannot replace a newer observation.");
  const record={id:key,target,status,reference,observedAt,bodyHash:body?digestBody(body):null,body,account:text(p.account,160),source:text(p.source,180),draftId:p.draftId?id(p.draftId):null};
  if(record.draftId&&store.get(t,"compliance-draft",record.draftId)?.target!==target)fail(400,"History must match the recorded draft destination.");
  if(old&&old.observedAt===observedAt){if(hash(old)!==hash(record))fail(409,"Conflicting outcome at the same observation time.");return old;}
  store.put(t,"compliance-history",key,record);store.audit(t,actor,"compliance.history-recorded",key);return record;
}
function quotedCSV(raw){
  const s=text(raw,200000),rows=[];let row=[],cell="",quoted=false,closed=false;
  for(let i=0;i<s.length;i++){const c=s[i];if(quoted){if(c==='"'){if(s[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;continue;}
    if(c==='"'){if(cell||closed)fail(400,"Malformed tracker CSV quoting.");quoted=true;}
    else if(c===","||c==="\r"||c==="\n"){row.push(cell);cell="";closed=false;if(c!==","){if(c==="\r"&&s[i+1]==="\n")i++;if(row.some(Boolean))rows.push(row);row=[];}}
    else{if(closed)fail(400,"Malformed tracker CSV quoting.");cell+=c;}}
  if(quoted)fail(400,"Unclosed tracker CSV quote.");if(cell||row.length){row.push(cell);rows.push(row);}if(rows.length>501)fail(413,"Import at most 500 campaign tracker rows.");return rows;
}
export function importTracker(store,t,p,actor,now=Date.now()){
  const source=text(p.source,180),account=text(p.account,160),observedAt=at(p.observedAt,now,"tracker date"),rows=quotedCSV(p.csv),header=rows.shift()??[];
  const cols=["Index","Planned date","Eastern time","Group","Facebook URL","Audience","Provisional short draft","Execution status as of Dec 15","Verified post URL"];
  if(cols.some(k=>!header.includes(k))||new Set(header).size!==header.length)fail(400,"Use the Gulf Wing campaign tracker CSV format with the original headers.");
  const unique=new Set();let imported=0;
  for(const values of rows){if(values.length!==header.length)fail(400,"Tracker row has the wrong columns.");const row=Object.fromEntries(header.map((h,i)=>[h,values[i]])),index=id(row.Index);
    if(unique.has(index))fail(400,"Duplicate tracker row index.");unique.add(index);
    const target=groupTarget(row["Facebook URL"]),key=hash([source,index]),body=text(row["Provisional short draft"],10000),outcome=row["Execution status as of Dec 15"];
    const intent=/recruit|job|hiring|empleo|trabajo/i.test(row.Audience)?"recruitment":"service";
    const data={id:key,kind:"group",target,group:text(row.Group,180),leadId:null,channel:null,intent,account,body,bodyHash:digestBody(body),claimsConfirmed:false,claimsRef:"",planned:text(row["Planned date"]+" "+row["Eastern time"]+" ET",100),archived:false,source,revision:1};
    const old=store.get(t,"compliance-draft",key);if(old){if(old.target!==target||old.source!==source||old.account!==account||old.bodyHash!==data.bodyHash)fail(409,"Tracker row conflicts with existing edited record.");}else{store.put(t,"compliance-draft",key,data);imported++;}
    const status=/^Published\b/i.test(outcome)?"published":/^Submitted\b/i.test(outcome)?"pending":/^Not submitted\b/i.test(outcome)?null:"uncertain";
    if(status){const postUrl=row["Verified post URL"];
      // A tracker excerpt is historical evidence, never current rule permission.
      const effective=status!=="uncertain"&&!postUrl?"uncertain":status,ref=postUrl?postReference(postUrl,target):source+":"+index;
      const existing=store.get(t,"compliance-history",hash([target,ref]));
      if(!existing||existing.observedAt<observedAt)recordHistory(store,t,{target,status:effective,postUrl:postUrl||undefined,reference:ref,observedAt:new Date(observedAt).toISOString(),body,account,source,draftId:key,verified:true},actor,now);
    }
  }
  store.audit(t,actor,"compliance.tracker-imported",hash(source));return {imported,rows:rows.length};
}
function words(body){return new Set(normalize(body).split(/\s+/).filter(Boolean));}
function near(a,b){if(a.size<12||b.size<12)return false;let common=0;for(const w of a)if(b.has(w))common++;return common/(a.size+b.size-common)>=.88;}
function context(store,t){
  const drafts=store.list(t,"compliance-draft"),all=[],history=[];
  for(const company of store.tenants()){for(const d of store.list(company.id,"compliance-draft"))if(!d.archived)all.push({...d,tenant:company.id,tokens:words(d.body)});for(const h of store.list(company.id,"compliance-history"))history.push({...h,tokens:words(h.body)});}
  return {drafts,all,history,rules:new Map(store.list(t,"compliance-rule").map(r=>[r.target,r]))};
}
function evaluate(store,t,d,ctx,now){
  const flags=[],flag=(category,code,message)=>flags.push({category,code,message});
  if(d.archived)return {state:"archived",flags:[]};
  if(!d.claimsConfirmed)flag("claims","claims-unverified","Verify the wording and business claims against approved facts.");
  if(store.globalStop()||store.tenant(t).paused)flag("permission","operations-paused","Company or global stop is active.");
  const token=words(d.body);
  if(d.kind==="group"){
    const r=ctx.rules.get(d.target),recent=ctx.history.filter(h=>h.target===d.target);
    if(!r||r.account!==d.account||now-r.observedAt>ruleTTL||r.observedAt>now)flag("rules","rules-unverified","Current account-specific group rules not verified.");
    else{
      if(r.membership!=="confirmed")flag("permission","membership-unverified","Membership/participation is not confirmed for this account.");
      if(r.permission!=="allowed"||!r.intents.includes(d.intent))flag("rules","promotion-not-permitted","Group has not expressly permitted this campaign category.");
      if(r.days.length){const weekday=new Intl.DateTimeFormat("en-US",{weekday:"short",timeZone:"America/New_York"}).format(new Date(now));const index=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].indexOf(weekday);if(!r.days.includes(index))flag("rules","promotion-day","Current Eastern day is outside the approved promotion days.");}
      if(!r.historyConfirmed||!r.historyCheckedAt||now-r.historyCheckedAt>historyTTL||r.historyCheckedAt>now)flag("rules","history-unverified","Refresh account-specific pending and published history within 24 hours.");
      for(const h of recent)if(h.status==="published"&&now-h.observedAt<(r.minimumHours??24)*hour){flag("duplicates","cadence-hold","A recorded post is within the group-specific posting interval.");break;}
    }
    if(!r)flag("rules","history-unverified","Check membership, group rules and pending/published history before posting.");
    if(recent.some(h=>h.status!=="published"))flag("duplicates","history-hold","Pending, uncertain, removed or declined outcome requires explicit reconciliation; never resubmit automatically.");
    if(recent.some(h=>h.draftId===d.id||h.bodyHash===d.bodyHash||near(h.tokens,token)))flag("duplicates","historical-duplicate","Same or near-identical previously recorded campaign; do not resubmit.");
    const peers=ctx.all.filter(x=>!(x.tenant===t&&x.id===d.id)&&x.kind==="group");
    if(peers.some(x=>x.target===d.target&&(x.bodyHash===d.bodyHash||near(token,x.tokens))))flag("duplicates","group-duplicate","Another draft targets this group with the same or similar message.");
    if(peers.some(x=>x.target!==d.target&&x.bodyHash===d.bodyHash))flag("duplicates","cross-group-copy","Identical text planned for multiple groups; review campaign relevance and avoid mass posting.");
  }else{
    const l=store.get(t,"lead",d.leadId);
    if(!l||l.mergedInto||["lost","handoff"].includes(l.stage)||!l.optIn)flag("permission","contact-permission-unverified","No active documented opt-in for this manual-contact lane.");
    if(l&&store.tenants().some(c=>store.get(c.id,"suppression",hash(l.email||l.id))))flag("permission","opted-out","Portfolio-wide opt-out; do not contact.");
    if(d.channel==="facebook-messenger")flag("permission","channel-assisted-only","No approved autonomous Messenger connector in this build; use permitted assistance only.");
    if(d.channel==="business-email"){
      if(!l?.email||!store.tenant(t).mailbox||d.account.toLowerCase()!==store.tenant(t).mailbox.toLowerCase())flag("permission","sender-unverified","Configured business mailbox and recipient are required.");
      if(!/unsubscribe|opt[ -]?out/i.test(d.body))flag("claims","opt-out-text","Commercial email draft needs a clear opt-out method; review other applicable requirements separately.");
    }
  }
  return {state:flags.length?"held":"ready-for-human-review",flags};
}
export function complianceView(store,t,now=Date.now()){
  const c=context(store,t),reviews=c.drafts.map(d=>{
    const v=evaluate(store,t,d,c,now),evidence=d.kind==="group"?[c.rules.get(d.target)?.revision??null,c.history.filter(h=>h.target===d.target).map(h=>[h.id,h.status,h.observedAt,h.bodyHash])]:[store.get(t,"lead",d.leadId)?.revision??null,store.tenant(t).revision];
    const signature=hash([d.revision,v,evidence]);const saved=store.get(t,"compliance-review",d.id);
    return {...d,...v,signature,reviewed:saved?.signature===signature?saved:null};
  });
  return {drafts:reviews,rules:[...c.rules.values()],history:store.list(t,"compliance-history"),counts:{total:reviews.length,held:reviews.filter(d=>d.state==="held").length,ready:reviews.filter(d=>d.state==="ready-for-human-review").length,archived:reviews.filter(d=>d.state==="archived").length},budget:0,mode:"Internal review only; no publish or send connector"};
}
export function neededComplianceSpecialists(store,t,now=Date.now()){
  const view=complianceView(store,t,now),needs=new Set();for(const d of view.drafts)for(const flag of d.flags)if(!d.reviewed?.specialists?.[flag.category])needs.add(flag.category);return [...needs];
}
export function complianceCycle(store,t,agent,now=Date.now()){
  store.assertRunning(t);const view=complianceView(store,t,now),category=agent.parentId==="campaign-compliance"&&Object.hasOwn(complianceSpecialists,agent.taskKey)?agent.taskKey:null;
  for(const d of view.drafts){if(d.archived||agent.parentId&&(!category||!d.flags.some(f=>f.category===category)))continue;
    const already=d.reviewed,missing=category&&!already?.specialists?.[category];
    if(!already||missing){const review=already?{...already,specialists:{...already.specialists}}:{signature:d.signature,state:d.state,flags:d.flags,specialists:{},at:now};
      if(missing)review.specialists[category]={name:agent.name,at:now};
      store.put(t,"compliance-review",d.id,review);store.audit(t,agent.id,"compliance.reviewed",d.id);}
  }
  const fresh=complianceView(store,t,now);return {state:"internal-compliance-review",counts:fresh.counts,budget:0,sent:0,published:0,at:now};
}
