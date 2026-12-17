import { OpsError,date,id,text,hash } from "./csv.mjs";
import { groupTarget } from "./campaign-compliance.mjs";

export const groupResearchAgent=["group-research","Group Research","Sales & Client Acquisition","summary"];
export const groupResearchSpecialists=Object.freeze({
  geography:"Regional Group Scout",
  audience:"Bilingual Audience Analyst",
  evidence:"Group Evidence Verifier",
  dedupe:"Group Duplicate & Handoff Coordinator",
});
const day=86400000,groupKind="group-research-observation",briefKind="group-research-brief",version=1;
const topicTerms=Object.freeze({
  "vacation-rentals":{en:"vacation rental hosts",es:"anfitriones alquiler vacacional"},
  "property-management":{en:"property managers",es:"administración de propiedades"},
  homeowners:{en:"homeowners",es:"propietarios de viviendas"},
  "local-business":{en:"local businesses",es:"negocios locales"},
  jobs:{en:"jobs hiring",es:"empleos trabajo"},
  cleaners:{en:"cleaning jobs",es:"trabajos de limpieza"},
  community:{en:"local community",es:"comunidad local"},
});
const intentTerms={service:{en:"services",es:"servicios"},recruitment:{en:"hiring jobs",es:"empleos contratación"},community:{en:"community",es:"comunidad"}};
const languageCodes=new Set(["en","es","other"]),campaignIntents=new Set(["service","recruitment","community"]);
const fail=(status,message)=>{throw new OpsError(status,message);};
function fields(p,allowed){if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).some(k=>!allowed.includes(k)))fail(400,"Unexpected group research field.");}
function key(v){return id(v).toLowerCase();}
function keys(values,max,label){
  if(!Array.isArray(values)||!values.length||values.length>max)fail(400,"Choose 1–"+max+" "+label+".");
  const rows=values.map(key);
  if(new Set(rows).size!==rows.length)fail(400,"Choose distinct "+label+".");
  return rows.sort();
}
function exactSet(values,allowed,max,label,empty=false){
  if(!Array.isArray(values)||(!empty&&!values.length)||values.length>max||new Set(values).size!==values.length||values.some(v=>!allowed.has(v)))fail(400,"Choose valid distinct "+label+".");
  return [...values].sort();
}
function observed(raw,now){
  if(typeof raw!=="string"||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{3})?Z$/.test(raw))fail(400,"Use an ISO UTC evidence observation timestamp.");
  date(raw.slice(0,10));const n=Date.parse(raw);
  if(!Number.isFinite(n)||n>now)fail(400,"Evidence cannot be observed in the future.");
  return n;
}
function evidenceDigest(record){const {revision,updatedAt,updatedBy,...data}=record;return hash(data);}
function updateCheck(old,newRecord,revision){
  if(old&&evidenceDigest(old)===evidenceDigest(newRecord))return false;
  if(!Number.isSafeInteger(revision)||revision!==(old?.revision??0))fail(409,"Refresh the evidence revision before editing.");
  return true;
}
function campaignIntent(p){return p.objective==="recruitment"?"recruitment":p.objective==="community"?"community":"service";}
function facebookPlan(p){return ["facebook","facebook-groups"].includes(p.channel);}
function areaLabel(v){const s=text(v,100);if(!/^[\p{L}\p{N} ,.'’\-]+$/u.test(s))fail(400,"Use a geographic area name, not a free-form search query.");return s;}
export function saveResearchBrief(store,t,p,actor,now=Date.now()){
  store.tenant(t);
  fields(p,["op","tenant","campaignId","planRevision","revision","areas","languages","topicTags","account"]);
  const campaignId=key(p.campaignId),plan=store.get(t,"campaign-manager-plan",campaignId);
  if(!plan||plan.revision!==p.planRevision||!facebookPlan(plan)||!["draft","reviewed"].includes(plan.status))fail(409,"Choose the current active Facebook campaign plan in this company.");
  if(!Array.isArray(p.areas)||!p.areas.length||p.areas.length>10)fail(400,"Choose 1–10 geographic areas.");
  const areas=p.areas.map(a=>{fields(a,["key","label"]);return {key:key(a.key),label:areaLabel(a.label)};}).sort((a,b)=>a.key.localeCompare(b.key));
  if(new Set(areas.map(a=>a.key)).size!==areas.length)fail(400,"Choose distinct area keys.");
  const languages=exactSet(p.languages,new Set(["en","es"]),2,"search languages");
  const topicTags=exactSet(p.topicTags,new Set(Object.keys(topicTerms)),7,"audience topics");
  const old=store.get(t,briefKind,campaignId),record={id:campaignId,campaignId,planRevision:plan.revision,intent:campaignIntent(plan),areas,languages,topicTags,
    account:text(p.account,160),revision:(old?.revision??0)+1,updatedAt:now,updatedBy:text(actor,100)};
  if(!updateCheck(old,record,p.revision))return old;
  if(!old&&store.list(t,briefKind).length>=250)fail(413,"Research brief limit reached.");
  store.put(t,briefKind,campaignId,record);store.audit(t,actor,"group-research.brief-saved",campaignId);return record;
}
export function recordGroupObservation(store,t,p,actor,now=Date.now()){
  store.tenant(t);
  fields(p,["op","tenant","target","name","areaKeys","languages","topicTags","intents","visibility","source","reference","observedAt","verified","revision"]);
  if(p.verified!==true||!["public","private","unknown"].includes(p.visibility)||
    !["controller-inspection","approved-group-export"].includes(p.source))fail(400,"Record authorized, attested group metadata and its observed source.");
  const target=groupTarget(p.target),groupId=hash(target),old=store.get(t,groupKind,groupId);
  const observedAt=observed(p.observedAt,now);
  const record={id:groupId,target,name:text(p.name,180),areaKeys:keys(p.areaKeys,20,"area keys"),
    languages:exactSet(p.languages,languageCodes,3,"observed languages",true),
    topicTags:exactSet(p.topicTags,new Set(Object.keys(topicTerms)),7,"observed topics"),
    intents:exactSet(p.intents,campaignIntents,3,"relevant intents"),visibility:p.visibility,source:p.source,
    reference:text(p.reference,400),observedAt,revision:(old?.revision??0)+1,updatedAt:now,updatedBy:text(actor,100)};
  if(!updateCheck(old,record,p.revision))return old;
  if(old&&observedAt<=old.observedAt)fail(409,"Corrections need newer observed evidence.");
  if(!old&&store.list(t,groupKind).length>=1000)fail(413,"Group observation limit reached.");
  store.put(t,groupKind,groupId,record);store.audit(t,actor,"group-research.observation-recorded",groupId);return record;
}
// Existing compliance records are discovery hints, not verified group fit.
// Canonical URLs dedupe deep links, mobile host and alternate case.
function knownGroups(store,t){
  const map=new Map();
  const add=(record,source)=>{
    if(!record.target)return;
    let target;try{target=groupTarget(record.target);}catch{return;}
    const old=map.get(target)??{id:hash(target),target,name:"",sources:new Set()};
    if(!old.name&&record.group)old.name=record.group;
    old.sources.add(source);
    map.set(target,old);
  };
  for(const x of store.list(t,"compliance-rule"))add(x,"rule");
  for(const x of store.list(t,"compliance-draft"))if(x.kind==="group")add(x,"draft");
  for(const x of store.list(t,"compliance-history"))add(x,"history");
  return map;
}
function match(a,b){const set=new Set(b);return a.filter(x=>set.has(x));}
function scopeOf(store,t,b){
  const p=store.get(t,"campaign-manager-plan",b.campaignId);
  if(!p||!["draft","reviewed"].includes(p.status)||!facebookPlan(p))return "inactive";
  return p.revision===b.planRevision?"current":"stale-plan-revision";
}
function ruleStatus(group,b,rules,hist,now){
  const relevant=hist.filter(h=>h.target===group.target&&h.account===b.account);
  if(relevant.some(h=>["pending","uncertain"].includes(h.status)))return "unresolved-post-history";
  const rule=rules.get(group.target);
  if(!rule||rule.account!==b.account||rule.observedAt>now||now-rule.observedAt>7*day)return "rule-evidence-required";
  if(rule.membership!=="confirmed")return "membership-review-required";
  if(rule.permission!=="allowed"||!rule.intents.includes(b.intent))return "permission-review-required";
  if(!rule.historyConfirmed||!rule.historyCheckedAt||rule.historyCheckedAt>now||now-rule.historyCheckedAt>day)return "history-refresh-required";
  return "prior-rule-evidence-review-exact-draft";
}
function searchQueries(b){
  const rows=[];
  for(const area of b.areas)for(const lang of b.languages)for(const topic of b.topicTags){
    const term=topicTerms[topic][lang],intent=intentTerms[b.intent][lang];
    rows.push({areaKey:area.key,language:lang,topic,query:'site:facebook.com/groups "'+area.label.replace(/"/g,"")+'" "'+term+'" '+intent});
  }
  return rows.slice(0,140);
}

export function groupResearchView(store,t,now=Date.now()){
  store.tenant(t);
  const groups=store.list(t,groupKind),groupTargets=new Set(groups.map(g=>g.target)),known=knownGroups(store,t),rules=new Map(store.list(t,"compliance-rule").map(r=>[r.target,r])),hist=store.list(t,"compliance-history");
  const briefs=store.list(t,briefKind).map(b=>{
    const scope=scopeOf(store,t,b),areas=b.areas.map(a=>a.key);
    const candidates=scope==="current"?groups.flatMap(g=>{
      const areaMatches=match(g.areaKeys,areas),languageMatches=match(g.languages,b.languages),topicMatches=match(g.topicTags,b.topicTags);
      if(!areaMatches.length||!topicMatches.length||!g.intents.includes(b.intent))return [];
      const age=now-g.observedAt,knownSources=known.get(g.target);
      const freshness=age<0||age>30*day?"stale":"recent";
      // A group with unknown language needs evidence; it is not assumed English.
      const fit=languageMatches.length?(freshness==="recent"?"matched":"refresh-evidence"):g.languages.length?"different-language":"language-evidence-required";
      const compliance=ruleStatus(g,b,rules,hist,now);
      const score=(fit==="matched"?1000:0)+areaMatches.length*10+topicMatches.length*5+languageMatches.length*3;
      return [{id:g.id,target:g.target,name:g.name,visibility:g.visibility,areaMatches,languageMatches,topicMatches,fit,freshness,
        observedAt:g.observedAt,compliance,existing:knownSources?"existing-campaign-record":"new-to-this-company-records",knownSources:knownSources?[...knownSources.sources].sort():[],score}];
    }).sort((a,b)=>b.score-a.score||a.target.localeCompare(b.target)):[];
    const knownUnresearched=scope==="current"?[...known.values()].filter(g=>!groupTargets.has(g.target)).sort((a,b)=>a.target.localeCompare(b.target)).map(g=>({target:g.target,name:g.name,sources:[...g.sources].sort(),state:"metadata-verification-required"})):[];
    const counts={matched:candidates.filter(g=>g.fit==="matched").length,languageEvidenceRequired:candidates.filter(g=>g.fit==="language-evidence-required").length,
      stale:candidates.filter(g=>g.freshness==="stale").length,differentLanguage:candidates.filter(g=>g.fit==="different-language").length,
      existing:candidates.filter(g=>g.existing==="existing-campaign-record").length,newToRecords:candidates.filter(g=>g.existing==="new-to-this-company-records").length,
      historyHold:candidates.filter(g=>g.compliance==="unresolved-post-history").length,knownUnresearched:knownUnresearched.length};
    return {...b,scope,counts,searchQueries:scope==="current"?searchQueries(b):[],candidates:candidates.slice(0,100),candidateLimitReached:candidates.length>100,knownUnresearched:knownUnresearched.slice(0,100),knownLimitReached:knownUnresearched.length>100};
  });
  return {version,at:now,state:"internal-group-research",briefs,
    observations:groups,counts:{briefs:briefs.length,currentBriefs:briefs.filter(b=>b.scope==="current").length,observations:groups.length,knownGroups:known.size},
    warnings:["Only Controller-attested observations and existing campaign records are used; no live search or scraping connector is enabled.",
    "Search queries are assisted tasks for an authorized operator. A match is not membership, permission, or publication clearance.",
    "New to records means absent from this company's compliance records, not newly discovered on Facebook."],budget:0,joined:0,published:0};
}
export function groupResearchCycle(store,t,agent,now=Date.now()){
  const v=groupResearchView(store,t,now);
  const briefs=v.briefs.slice(0,25).map(b=>({campaignId:b.campaignId,planRevision:b.planRevision,scope:b.scope,counts:b.counts,
    candidates:b.candidates.slice(0,30),candidateLimitReached:b.candidateLimitReached||b.candidates.length>30,searchQueries:b.searchQueries.slice(0,30),
    queryLimitReached:b.searchQueries.length>30,knownUnresearched:b.knownUnresearched.slice(0,30)}));
  let section={};
  switch(agent.parentId?(agent.parentId===groupResearchAgent[0]?agent.taskKey:"unrecognized"):"root"){
    case "root":section={counts:v.counts,briefs,warnings:v.warnings};break;
    case "geography":section={briefs:briefs.map(({campaignId,scope,searchQueries,candidates})=>({campaignId,scope,searchQueries,candidates:candidates.map(({id,target,name,areaMatches,fit})=>({id,target,name,areaMatches,fit}))}))};break;
    case "audience":section={briefs:briefs.map(({campaignId,scope,candidates})=>({campaignId,scope,candidates:candidates.map(({id,target,name,languageMatches,topicMatches,fit})=>({id,target,name,languageMatches,topicMatches,fit}))}))};break;
    case "evidence":section={warnings:v.warnings,briefs:briefs.map(({campaignId,scope,candidates,knownUnresearched})=>({campaignId,scope,candidates:candidates.map(({id,target,observedAt,freshness,compliance})=>({id,target,observedAt,freshness,compliance})),knownUnresearched}))};break;
    case "dedupe":section={briefs:briefs.map(({campaignId,scope,counts,candidates})=>({campaignId,scope,counts,candidates:candidates.map(({id,target,existing,knownSources,compliance})=>({id,target,existing,knownSources,compliance}))}))};break;
    default:section={warning:"Unrecognized specialist scope."};
  }
  return {state:v.state,at:now,agent:agent.name,environment:store.environment,...section,briefCount:v.briefs.length,summaryLimited:v.briefs.length>25,budget:0,joined:0,published:0,sent:0,spendAuthorized:0};
}
