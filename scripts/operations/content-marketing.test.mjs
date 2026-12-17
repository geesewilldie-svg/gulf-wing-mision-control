import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync} from "node:fs";
import path from "node:path";
import {tmpdir} from "node:os";
import {Operations} from "../../lib/operations/store.mjs";
import {runOnce} from "../../lib/operations/worker.mjs";
import {saveManagerPlan,managerView,queueManagerHandoff} from "../../lib/operations/campaign-manager.mjs";
import {recordGroupObservation,saveResearchBrief,groupResearchView,groupResearchCycle,groupResearchSpecialists} from "../../lib/operations/group-research.mjs";
import {hash,normalize} from "../../lib/operations/csv.mjs";
import {saveContentBrief,contentView,stageContentProposal,contentCycle,contentSpecialists} from "../../lib/operations/content-marketing.mjs";
import {portfolioAgentGraph} from "../../lib/operations/agent-graph.mjs";
import {normalizeGraph,networkLayout} from "../../public/neural-agent-network.mjs";
const tenant="gulf-wing-cohosting",actor="fixture-controller",now=Date.parse("2026-12-17T12:00:00Z"),day=86400000;
const planPayload={op:"campaign-manager.plan.save",id:"fixture-recruitment",revision:0,title:"Example recruitment",objective:"recruitment",channel:"facebook",audienceKey:"cleaning-crews",offerKey:"recruitment",startAt:"2026-12-18T12:00:00-05:00",endAt:"2026-12-20T12:00:00-05:00",status:"reviewed",draftIds:[]};
const briefPayload={op:"group-research.brief.save",campaignId:planPayload.id,planRevision:1,revision:0,areas:[{key:"cape-coral",label:"Cape Coral"},{key:"hernando-beach",label:"Hernando Beach"}],languages:["en","es"],topicTags:["jobs","cleaners"],account:"fixture-account"};
const groupPayload={op:"group-research.observation.record",target:"https://www.facebook.com/groups/fixture-a/",name:"Sample jobs group",areaKeys:["cape-coral"],languages:["en","es"],topicTags:["jobs","cleaners"],intents:["recruitment"],visibility:"public",source:"controller-inspection",reference:"PRIVATE FIXTURE REFERENCE",observedAt:"2026-12-16T12:00:00Z",verified:true,revision:0};
process.env.NEXUS_OPERATIONS_ENV="test";
function setup(t){const s=new Operations(mkdtempSync(path.join(tmpdir(),"nexus-group-research-")));t.after(()=>s.close());return s;}
const plan=(s,p={},company=tenant)=>s.tx(()=>saveManagerPlan(s,company,{...planPayload,...p},actor,now));
const brief=(s,p={},company=tenant)=>s.tx(()=>saveResearchBrief(s,company,{...briefPayload,...p},actor,now));
const group=(s,p={},company=tenant)=>s.tx(()=>recordGroupObservation(s,company,{...groupPayload,...p},actor,now));
const view=(s,company=tenant,at=now)=>groupResearchView(s,company,at);

const wording=[{areaKey:"cape-coral",language:"en",body:"We welcome cleaning crew inquiries. Please contact the company for details.",evidenceRef:"fixture approved English wording"},{areaKey:"cape-coral",language:"es",body:"Recibimos consultas de equipos de limpieza. Comuníquese con la empresa para más información.",evidenceRef:"fixture approved Spanish wording"}];
const payload={op:"content-marketing.brief.save",campaignId:planPayload.id,planRevision:1,researchRevision:1,revision:0,wording,confirm:true};
function prepare(s){plan(s);brief(s);group(s);return s.tx(()=>saveContentBrief(s,tenant,payload,actor,now));}
const cv=s=>contentView(s,tenant,now);
const stage=(s,proposal,extra={})=>s.tx(()=>stageContentProposal(s,tenant,{op:"content-marketing.proposal.stage",campaignId:planPayload.id,revision:1,signature:proposal.signature,confirm:true,...extra},actor,now));
test("matches only attested area and language; exact approved copy; no external authority",t=>{
  const s=setup(t);prepare(s);group(s,{target:"https://facebook.com/groups/spanish-only/",languages:["es"]});group(s,{target:"https://facebook.com/groups/wrong-area/",areaKeys:["hernando-beach"]});
  const b=cv(s).briefs[0];assert.equal(b.counts.proposals,3);assert.equal(b.proposals.filter(p=>p.language==="es").length,2);
  assert.ok(b.proposals.every(p=>wording.some(w=>w.body===p.body)));assert.equal(cv(s).published,0);
  assert.ok(!JSON.stringify(contentCycle(s,tenant,{name:"Content Marketing"},now)).includes(wording[0].body));
});
test("invalid brief, unsupported language and stale revisions fail closed",t=>{
  const s=setup(t);assert.throws(()=>s.tx(()=>saveContentBrief(s,tenant,payload,actor,now)),/current/);
  plan(s);brief(s);group(s);
  for(const p of [{confirm:false},{researchRevision:2},{wording:[{...wording[0],language:"fr"}]},{wording:[{...wording[0],evidenceRef:""}]}])
    assert.throws(()=>s.tx(()=>saveContentBrief(s,tenant,{...payload,...p},actor,now)));
  s.tx(()=>saveContentBrief(s,tenant,payload,actor,now));
  const proposal=cv(s).briefs[0].proposals[0];brief(s,{revision:1,topicTags:["jobs"]});
  assert.equal(cv(s).briefs[0].scope,"revision-or-window-hold");assert.throws(()=>stage(s,proposal),/Refresh/);
});
test("explicit stage is idempotent, exact, ordinary compliance draft with unconfirmed claims",t=>{
  const s=setup(t);prepare(s);const p=cv(s).briefs[0].proposals[0];
  assert.throws(()=>stage(s,p,{confirm:false}),/Confirm/);
  assert.throws(()=>stage(s,p,{signature:"wrong"}),/changed/);
  const receipt=stage(s,p),draft=s.get(tenant,"compliance-draft",receipt.draftId);
  assert.equal(draft.body,p.body);assert.equal(draft.claimsConfirmed,false);assert.equal(stage(s,p).draftId,receipt.draftId);
  assert.equal(s.list(tenant,"compliance-draft").length,1);
});
test("unresolved history blocks stage; same-target wording duplicates stay held",t=>{
  const s=setup(t);prepare(s);let p=cv(s).briefs[0].proposals[0];
  s.tx(()=>s.put(tenant,"compliance-history","fixture",{target:p.target,account:"fixture-account",status:"pending"}));
  assert.equal(cv(s).briefs[0].proposals[0].state,"history-hold");assert.throws(()=>stage(s,p),/history/);
  s.tx(()=>s.put(tenant,"compliance-history","fixture",{target:p.target,account:"fixture-account",status:"declined"}));
  s.tx(()=>s.put(tenant,"compliance-draft","fixture",{id:"fixture",kind:"group",target:p.target,account:"fixture-account",bodyHash:hash(normalize(p.body)),archived:false}));
  assert.equal(cv(s).briefs[0].proposals[0].state,"duplicate-hold");assert.throws(()=>stage(s,p),/duplicate/);
});
test("manager exposes current content and confirms internal handoff only",t=>{
  const s=setup(t);plan(s);brief(s);group(s);
  const q=()=>s.tx(()=>queueManagerHandoff(s,tenant,{op:"campaign-manager.handoff.queue",id:planPayload.id,revision:1,phase:"content-marketing",confirm:true},actor,now+day));
  assert.throws(q,/content brief/);s.tx(()=>saveContentBrief(s,tenant,payload,actor,now));
  assert.equal(managerView(s,tenant,now).plans[0].marketing.counts.proposals,2);
  const receipt=q();assert.equal(s.job(tenant,receipt.jobId).agent,"content-marketing");assert.equal(s.job(tenant,receipt.jobId).state,"approval");
});
test("registration, worker and four scoped children visible in Core, Galaxy and Graph",async t=>{
  const s=setup(t);prepare(s);s.command(tenant,{op:"agent.save",id:"content-marketing",mode:"autonomous",paused:false},actor);
  s.tx(()=>s.enqueue(tenant,"content-marketing","summary",{},"fixture-content-root",actor));
  let count=0;for(let i=0;i<8;i++){const j=await runOnce(s,"content-fixture");if(!j)break;assert.equal(j.state,"completed");count++;}
  assert.equal(count,5);assert.equal(s.get(tenant,"summary","content-marketing").published,0);
  const graph=normalizeGraph(portfolioAgentGraph(s));assert.ok(!graph.nodes.some(n=>n.id==="facebook:content"));
  const root=graph.nodes.find(n=>n.label==="Content Marketing"&&n.group==="agent");assert.ok(root);
  for(const name of Object.values(contentSpecialists)){const child=graph.nodes.find(n=>n.label===name);assert.ok(child);assert.ok(graph.edges.some(e=>e.source===root.id&&e.target===child.id&&e.type==="delegates"));}
  assert.ok(graph.edges.some(e=>e.source==="ops:"+tenant+":campaign-manager"&&e.target===root.id&&e.type==="role"));
  for(const mode of ["Core","Galaxy","Graph"])assert.equal(Object.keys(networkLayout(graph,mode,390,270)).length,graph.nodes.length);
});
