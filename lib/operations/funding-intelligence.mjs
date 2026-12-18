import { OpsError, text, date, hash } from "./csv.mjs";
export const fundingAgent = ["grant-funding","Grant · Funding Intelligence","Intelligence","summary"];
// Research leads only: no award, fee, deadline or eligibility is claimed.
export const fundingLeads = Object.freeze([
  ["business-freedom","Business Freedom Grant","cash"],
  ["shophand","Shophand Small Business Boost","cash"],
  ["mastercard","Mastercard Dreams Built Here","cash"],
  ["verizon","Verizon Small Business Digital Ready","cash"],
  ["nsf","NSF America's Seed Fund","research"],
  ["microsoft","Microsoft for Startups","credits"],
  ["nvidia","NVIDIA Inception","credits"],
  ["cloudflare","Cloudflare for Startups","credits"],
  ["aws","AWS Activate","credits"],
  ["google","Google for Startups","credits"],
  ["mongodb","MongoDB for Startups","credits"],
  ["elevenlabs","ElevenLabs Startup Grant","credits"],
  ["careersource","CareerSource workforce training","reimbursement"],
  ["quick-response","Florida Quick Response Training","reimbursement"],
  ["incumbent-worker","Incumbent Worker Training","reimbursement"],
  ["high-tech-corridor","Florida High Tech Corridor","matching"],
].map(([id,name,kind])=>Object.freeze({id,name,kind})));
const fail=(status,message)=>{throw new OpsError(status,message)};
const evidenceKind="funding-evidence",receiptKind="funding-receipt";
const DAY=86400000;
const federalTerms=["small business innovation research","small business technology transfer","workforce training","small business"];
function key(v){return text(v,80).toLowerCase();}
function source(v){try{const u=new URL(text(v,600));if(u.protocol!=="https:"||u.username||u.password||u.search||u.hash)throw Error();return u.href;}catch{fail(400,"Provide an HTTPS program source URL without credentials, query or fragment.");}}
function plainFields(p,fields){if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).some(k=>!fields.includes(k)))fail(400,"Unexpected funding field.");}
function yes(v){return v===true;}
function time(v,now){if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(v)||!Number.isFinite(Date.parse(v))||Date.parse(v)>now)fail(400,"Use a non-future UTC observation timestamp.");date(v.slice(0,10));return Date.parse(v);}
function dayAt(now){return new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);}
export function recordFundingEvidence(store,t,p,actor,now=Date.now()){
  store.tenant(t);
  plainFields(p,["op","tenant","id","name","kind","source","observedAt","revision","cycle","deadline","open","eligible","free","noMatch","noBilling","factsVerified","requirements","amount","attested"]);
  const id=key(p.id);if(!/^[a-z0-9-]+$/.test(id))fail(400,"Use a stable program id.");
  const seed=fundingLeads.find(x=>x.id===id);
  const old=store.get(t,evidenceKind,id);
  if(p.attested!==true)fail(400,"Controller must attest source and entity-specific checks.");
  if(!Number.isInteger(p.revision)||p.revision!==(old?.revision??0))fail(409,"Refresh current evidence first.");
  const kind=seed?.kind??p.kind;if(!["cash","credits","research","reimbursement","matching"].includes(kind))fail(400,"Unknown funding type.");
  const cycle=text(p.cycle,100);
  const observedAt=time(p.observedAt,now);
  if(old&&observedAt<=old.observedAt)fail(409,"Use newer source evidence.");
  if(!old&&store.list(t,evidenceKind).length>=250)fail(413,"Evidence limit reached.");
  const row={id,name:seed?.name??text(p.name,180),kind,cycle,source:source(p.source),observedAt,deadline:date(p.deadline),amount:text(p.amount??"",150,true),
    open:yes(p.open),eligible:yes(p.eligible),free:yes(p.free),noMatch:yes(p.noMatch),noBilling:yes(p.noBilling),factsVerified:yes(p.factsVerified),
    requirements:text(p.requirements,3000),revision:(old?.revision??0)+1,actor:text(actor,100)};
  store.put(t,evidenceKind,id,row);store.audit(t,actor,"funding.evidence-recorded",id);return row;
}
export function recordFundingReceipt(store,t,p,actor,now=Date.now()){
  store.tenant(t);plainFields(p,["op","tenant","id","cycle","state","reference","attested","revision","nextDeadline","notes"]);
  const id=key(p.id),e=store.get(t,evidenceKind,id),cycle=text(p.cycle,100);
  if(!e||e.cycle!==cycle||p.attested!==true)fail(409,"Current opportunity and Controller receipt required.");
  const rid=hash([id,cycle]),old=store.get(t,receiptKind,rid);
  if(p.revision!==(old?.revision??0))fail(409,"Refresh receipt revision.");
  if(!["uncertain","submitted","awarded","declined","withdrawn"].includes(p.state))fail(400,"Unknown receipt state.");
  if(old&&["awarded","declined","withdrawn"].includes(old.state))fail(409,"Final outcome already recorded; preserve history.");
  if(old?.state==="submitted"&&p.state==="uncertain")fail(409,"Retain confirmed submission history.");
  const row={id:rid,programId:id,cycle,state:p.state,reference:text(p.reference,400),nextDeadline:date(p.nextDeadline),notes:text(p.notes??"",1500,true),ownerReported:true,at:now,revision:(old?.revision??0)+1,actor:text(actor,100)};
  store.put(t,receiptKind,rid,row);store.audit(t,actor,"funding.receipt-recorded",rid);return row;
}
export function fundingView(store,t,now=Date.now()){
  const company=store.tenant(t), evidence=store.list(t,evidenceKind),receipts=store.list(t,receiptKind),map=new Map(evidence.map(x=>[x.id,x]));
  const discovery=store.get(t,"funding-discovery","federal")??null;
  const federal=store.list(t,"funding-federal");
  const leads=[...fundingLeads,...federal.filter(x=>!map.has(x.id)),...evidence.filter(x=>!fundingLeads.some(y=>y.id===x.id))];
  const today=dayAt(now);
  const rows=leads.map(lead=>{
    const e=map.get(lead.id),receipt=e&&receipts.find(r=>r.programId===e.id&&r.cycle===e.cycle);
    let state="research-required",missing=[];
    if(receipt)state="owner-reported-"+receipt.state;
    else if(e){
      if(e.observedAt>now||now-e.observedAt>7*DAY)missing.push("fresh source evidence");
      if(!e.open)missing.push("open application window");
      if(!e.eligible)missing.push("entity-specific eligibility");
      if(!e.free)missing.push("zero application fee");
      if(!e.noMatch)missing.push("no matching funds or reimbursement outlay");
      if(!e.noBilling)missing.push("no payment method or usage billing exposure");
      if(!e.factsVerified||!company.facts?.trim())missing.push("verified current entity facts");
      if(!e.deadline)missing.push("confirmed deadline or rolling-window review");
      else if(e.deadline<=today)missing.push("deadline reached or same-day time unverified");
      state=missing.length?"blocked":"draft-ready";
    }
    return {id:lead.id,name:lead.name,kind:lead.kind,state,missing,evidence:e??null,discovery:lead.discovery??null,receipt:receipt??null,
      draft:state==="draft-ready"?{applicant:company.name,program:lead.name,cycle:e.cycle,companyFacts:company.facts,requirements:e.requirements,source:e.source,deadline:e.deadline,review:"Draft only. Verify each answer, terms and exact deadline; obtain owner approval before any external filing."}:null};
  }).sort((a,b)=>Number(b.state==="draft-ready")-Number(a.state==="draft-ready")||(a.evidence?.deadline||"9999").localeCompare(b.evidence?.deadline||"9999")||a.id.localeCompare(b.id));
  return {agent:fundingAgent[1],state:"internal-funding-watch",at:now,budget:0,rows,receipts,discovery,counts:{leads:rows.length,draftReady:rows.filter(r=>r.state==="draft-ready").length,blocked:rows.filter(r=>r.state==="blocked").length,researchRequired:rows.filter(r=>r.state==="research-required").length},
    warnings:["Seed leads are research targets, not verified open offers. Federal searches require an explicitly allowlisted official API domain; private/state programs remain assisted.","Eligibility and receipts are Controller-attested; this agent does not certify, send, file, register, accept terms or activate billable resources.","Existing employer and entity facts must be verified; 1099 contractors do not automatically qualify for workforce reimbursements."]};
}
export function fundingCycle(store,t,agent,now=Date.now(),discovery){
  if(discovery){
    const old=store.get(t,"funding-discovery","federal");
    if(discovery.state==="received"){
      const existing=new Set(store.list(t,"funding-federal").map(x=>x.id));
      for(const row of discovery.rows){
        if(!existing.has(row.id)&&existing.size>=500)continue;
        store.put(t,"funding-federal",row.id,row);existing.add(row.id);
      }
    }
    store.put(t,"funding-discovery","federal",{state:discovery.state,at:now,keyword:discovery.keyword,nextIndex:discovery.state==="received"?((old?.nextIndex??0)+1)%federalTerms.length:old?.nextIndex??0,count:discovery.rows?.length??0});
  }
  const view=fundingView(store,t,now);
  return {...view,agent:agent.name,rows:view.rows.slice(0,50),receipts:view.receipts.slice(0,50),limited:view.rows.length>50||view.receipts.length>50,submittedByAgent:0,spent:0};
}

 // Read-only public search. No company data or credentials leave the host.
export async function discoverFederalFunding(store,t,{fetcher=fetch,now=Date.now()}={}){
  const tenant=store.tenant(t),old=store.get(t,"funding-discovery","federal");
  if(!tenant.domains.includes("api.grants.gov"))return null;
  const keyword=federalTerms[(old?.nextIndex??0)%federalTerms.length];
  if(old&&now-old.at<3600000)return null;
  try{
    const response=await fetcher("https://api.grants.gov/v1/api/search2",{
      method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({rows:10,keyword,oppStatuses:"forecasted|posted"}),redirect:"error",signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw Error();
    const reader=response.body.getReader();let size=0;const chunks=[];
    for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>512000){await reader.cancel();throw Error();}chunks.push(Buffer.from(value));}
    const payload=JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if(payload.errorcode!==0||!Array.isArray(payload.data?.oppHits))throw Error();
    const rows=[];
    for(const item of payload.data.oppHits.slice(0,10)){
      const raw=String(item.id??"");
      if(!/^\d{1,20}$/.test(raw)||typeof item.title!=="string"||!item.title.trim()||item.title.length>300||!["posted","forecasted"].includes(item.oppStatus))continue;
      rows.push({id:"federal-"+raw,name:item.title,kind:"research",discovery:{source:"Grants.gov search2",opportunityId:raw,agency:String(item.agencyName??"").slice(0,150),status:item.oppStatus,reportedCloseDate:String(item.closeDate??"").slice(0,30),observedAt:now}});
    }
    return {state:"received",keyword,rows};
  }catch{return {state:"unavailable",keyword,rows:[]};}
}
