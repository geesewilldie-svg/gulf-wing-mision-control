import { OpsError,id,text,hash,normalize } from "./csv.mjs";
import { groupResearchView } from "./group-research.mjs";
import { saveComplianceDraft } from "./campaign-compliance.mjs";
import { effectiveAgent } from "./subagents.mjs";

export const contentAgent=["content-marketing","Content Marketing","Sales & Client Acquisition","summary"];
export const contentSpecialists=Object.freeze({
  copy:"Campaign Copy Strategist",language:"Bilingual Copy Editor",
  claims:"Claim Evidence Reviewer",handoff:"Content Duplicate & Handoff Guard",
});
const kind="content-marketing-brief",receiptKind="content-marketing-receipt";
const fail=(status,message)=>{throw new OpsError(status,message);};
const key=v=>id(v).toLowerCase();
function only(p,fields){
  if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).some(k=>!fields.includes(k)))fail(400,"Unexpected content marketing input.");
}
function current(store,t,campaignId,now){
  const plan=store.get(t,"campaign-manager-plan",campaignId);
  const research=groupResearchView(store,t,now).briefs.find(b=>b.campaignId===campaignId);
  return {plan,research,valid:!!plan&&plan.status==="reviewed"&&now<plan.end&&research?.scope==="current"&&research.planRevision===plan.revision};
}
// Controller supplies exact reviewed wording per geography and language.
// No claims, translations, pay rates, qualifications or contact details are inferred.
export function saveContentBrief(store,t,p,actor,now=Date.now()){
  store.tenant(t);
  only(p,["op","tenant","campaignId","planRevision","researchRevision","revision","wording","confirm"]);
  const campaignId=key(p.campaignId),{plan,research,valid}=current(store,t,campaignId,now);
  if(!valid||p.planRevision!==plan.revision||p.researchRevision!==research.revision)fail(409,"Review current campaign and group research revisions first.");
  if(p.confirm!==true)fail(400,"Confirm exact wording and source references for internal drafting.");
  if(!Array.isArray(p.wording)||!p.wording.length||p.wording.length>20)fail(400,"Choose one or more area/language wording pairs.");
  const entries=p.wording.map(w=>{
    only(w,["areaKey","language","body","evidenceRef"]);
    const areaKey=key(w.areaKey),language=w.language;
    if(!research.areas.some(a=>a.key===areaKey)||!research.languages.includes(language))fail(400,"Wording must match a research area and language.");
    return {areaKey,language,body:text(w.body,5000),evidenceRef:text(w.evidenceRef,500)};
  }).sort((a,b)=>(a.areaKey+":"+a.language).localeCompare(b.areaKey+":"+b.language));
  if(new Set(entries.map(w=>w.areaKey+":"+w.language)).size!==entries.length)fail(400,"Choose distinct area/language pairs.");
  const old=store.get(t,kind,campaignId);
  if(p.revision!==(old?.revision??0))fail(409,"Refresh the content brief revision.");
  if(!old&&store.list(t,kind).length>=250)fail(413,"Content brief limit reached.");
  const record={id:campaignId,campaignId,planRevision:plan.revision,researchRevision:research.revision,revision:(old?.revision??0)+1,wording:entries,updatedAt:now,updatedBy:text(actor,100)};
  store.put(t,kind,campaignId,record);store.audit(t,actor,"content-marketing.brief-saved",campaignId);return record;
}
export function contentView(store,t,now=Date.now(),researchView=null){
  store.tenant(t);
  const rv=researchView??groupResearchView(store,t,now);
  const drafts=store.list(t,"compliance-draft"),history=store.list(t,"compliance-history");
  const briefs=store.list(t,kind).map(b=>{
    const plan=store.get(t,"campaign-manager-plan",b.campaignId),research=rv.briefs.find(x=>x.campaignId===b.campaignId);
    const valid=plan?.status==="reviewed"&&now<plan.end&&plan.revision===b.planRevision&&research?.scope==="current"&&research.revision===b.researchRevision;
    const proposals=[];
    if(valid)for(const g of research.candidates){
      if(g.fit!=="matched")continue;
      for(const w of b.wording){
        if(!g.areaMatches.includes(w.areaKey)||!g.languageMatches.includes(w.language))continue;
        const sig=hash([b.id,b.revision,b.planRevision,b.researchRevision,g.id,g.observedAt,g.target,w.areaKey,w.language,w.body,w.evidenceRef,research.account]);
        const receipt=store.get(t,receiptKind,sig),bodyHash=hash(normalize(w.body));
        const unresolved=history.some(h=>h.target===g.target&&h.account===research.account&&["pending","uncertain"].includes(h.status));
        const duplicate=drafts.some(d=>d.kind==="group"&&d.target===g.target&&d.account===research.account&&!d.archived&&d.bodyHash===bodyHash)
          ||history.some(h=>h.target===g.target&&h.account===research.account&&h.bodyHash===bodyHash&&["published","pending","uncertain"].includes(h.status));
        const state=receipt?"staged":unresolved?"history-hold":duplicate?"duplicate-hold":"private-draft";
        proposals.push({signature:sig,target:g.target,group:g.name,areaKey:w.areaKey,language:w.language,body:w.body,evidenceRef:w.evidenceRef,state,
          compliance:g.compliance,receipt:receipt?{draftId:receipt.draftId}:null});
      }
    }
    const counts={proposals:proposals.length,ready:proposals.filter(p=>p.state==="private-draft").length,held:proposals.filter(p=>p.state.endsWith("-hold")).length,staged:proposals.filter(p=>p.state==="staged").length};
    return {campaignId:b.campaignId,revision:b.revision,planRevision:b.planRevision,researchRevision:b.researchRevision,scope:valid?"current":"revision-or-window-hold",counts,proposals:proposals.slice(0,100),limited:proposals.length>100};
  });
  return {at:now,state:"private-content-drafting",briefs,counts:{briefs:briefs.length,currentBriefs:briefs.filter(b=>b.scope==="current").length,proposals:briefs.reduce((n,b)=>n+b.counts.proposals,0)},budget:0,sent:0,published:0,spendAuthorized:0};
}
export function stageContentProposal(store,t,p,actor,now=Date.now()){
  only(p,["op","tenant","campaignId","revision","signature","confirm"]);
  store.assertRunning(t);
  const a=effectiveAgent(store,t,contentAgent[0]);if(!a||a.paused)fail(403,"Content Marketing is unavailable.");
  if(p.confirm!==true)fail(400,"Confirm the exact private draft handoff.");
  const campaignId=key(p.campaignId),v=contentView(store,t,now).briefs.find(b=>b.campaignId===campaignId);
  if(v?.scope!=="current"||v.revision!==p.revision)fail(409,"Refresh current content and campaign revisions.");
  const proposal=v.proposals.find(x=>x.signature===p.signature);
  if(!proposal)fail(409,"Proposal changed or is unavailable.");
  const prior=store.get(t,receiptKind,proposal.signature);
  if(prior)return prior;
  if(proposal.state!=="private-draft")fail(409,"Resolve duplicate or unresolved history first.");
  const research=store.get(t,"group-research-brief",campaignId);
  const draft=saveComplianceDraft(store,t,{id:"cm-"+proposal.signature,revision:0,kind:"group",target:proposal.target,group:proposal.group,intent:research.intent,account:research.account,body:proposal.body,claimsConfirmed:false},actor);
  const receipt={id:proposal.signature,campaignId,revision:v.revision,draftId:draft.id,at:now};
  store.put(t,receiptKind,receipt.id,receipt);store.audit(t,actor,"content-marketing.staged",receipt.id);return receipt;
}
// Worker summaries omit copy, source references, and account identifiers.
export function contentCycle(store,t,agent,now=Date.now()){
  const v=contentView(store,t,now);
  const briefs=v.briefs.slice(0,25).map(b=>({campaignId:b.campaignId,scope:b.scope,revision:b.revision,counts:b.counts,
    proposals:b.proposals.slice(0,30).map(({signature,target,areaKey,language,state,compliance})=>({signature,target,areaKey,language,state,compliance}))}));
  const role=agent.parentId?(agent.parentId===contentAgent[0]?agent.taskKey:"unknown"):"root";
  const rows=role==="root"||role==="copy"||role==="handoff"?briefs:role==="language"?briefs.map(b=>({...b,proposals:b.proposals.map(({areaKey,language,state})=>({areaKey,language,state}))})):role==="claims"?briefs.map(b=>({campaignId:b.campaignId,scope:b.scope,counts:b.counts,review:"Controller wording needs independent compliance claim confirmation."})):[];
  return {state:v.state,at:now,agent:agent.name,environment:store.environment,counts:v.counts,briefs:rows,budget:0,sent:0,published:0,spendAuthorized:0};
}
