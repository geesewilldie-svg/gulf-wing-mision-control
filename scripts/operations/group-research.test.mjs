import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync} from "node:fs";
import path from "node:path";
import {tmpdir} from "node:os";
import {Operations} from "../../lib/operations/store.mjs";
import {runOnce} from "../../lib/operations/worker.mjs";
import {saveManagerPlan,managerView,queueManagerHandoff} from "../../lib/operations/campaign-manager.mjs";
import {recordGroupObservation,saveResearchBrief,groupResearchView,groupResearchCycle,groupResearchSpecialists} from "../../lib/operations/group-research.mjs";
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
test("exact URL attestation, canonical dedupe and revision guard",t=>{
  const s=setup(t);const g=group(s);assert.equal(group(s,{target:"https://m.facebook.com/groups/FIXTURE-A"}).id,g.id);
  assert.equal(view(s).observations.length,1);
  for(const bad of [{target:"https://facebook.com/groups/fixture-a/posts/12"},{target:"https://facebook.example/groups/fixture-a/"},{target:"https://facebook.com/groups/fixture-a/?ref=example"},{verified:false},{source:"scraper"},{observedAt:"2026-12-18T00:00:00Z"},{observedAt:"2026-02-30T00:00:00Z"},{languages:["xx"]},{topicTags:["unknown"]},{memberNames:["someone"]}])assert.throws(()=>group(s,bad));
  assert.throws(()=>group(s,{name:"Changed"}),/revision/);
  assert.throws(()=>group(s,{name:"Changed",revision:1}),/newer/);
  assert.equal(group(s,{name:"Changed",revision:1,observedAt:"2026-12-17T10:00:00Z"}).revision,2);
});
test("brief requires current company plan, exact geography, bilingual assisted queries and stale revision handling",t=>{
  const s=setup(t);assert.throws(()=>brief(s),/current/);plan(s);
  assert.throws(()=>brief(s,{areas:[{key:"cape-coral",label:"Cape Coral"},{key:"CAPE-CORAL",label:"Other"}]}),/distinct/);
  assert.throws(()=>brief(s,{areas:[{key:"cape-coral",label:"Cape Coral OR site:other"}]}),/geographic/);
  const b=brief(s);assert.equal(b.revision,1);
  const q=view(s).briefs[0].searchQueries;assert.equal(q.length,8);assert.ok(q.some(x=>x.language==="es"&&x.query.includes("empleos")));
  assert.ok(q.every(x=>x.query.startsWith("site:facebook.com/groups")&&!x.query.includes("fixture-account")));
  plan(s,{title:"Updated scope",revision:1});assert.equal(view(s).briefs[0].scope,"stale-plan-revision");
  assert.equal(view(s).briefs[0].searchQueries.length,0);
  brief(s,{planRevision:2,revision:1});assert.equal(view(s).briefs[0].scope,"current");
});
test("match observed geography, topics, intent and language; unknown is not English; stale is not current",t=>{
  const s=setup(t);plan(s);brief(s);group(s);
  group(s,{target:"https://facebook.com/groups/fixture-b/",languages:[],areaKeys:["hernando-beach"]});
  group(s,{target:"https://facebook.com/groups/fixture-c/",languages:["other"]});
  group(s,{target:"https://facebook.com/groups/fixture-d/",observedAt:"2026-10-01T00:00:00Z"});
  group(s,{target:"https://facebook.com/groups/fixture-e/",areaKeys:["unrelated-area"]});
  group(s,{target:"https://facebook.com/groups/fixture-f/",intents:["service"]});
  const b=view(s).briefs[0];assert.equal(b.counts.matched,1);assert.equal(b.counts.languageEvidenceRequired,1);assert.equal(b.counts.differentLanguage,1);assert.equal(b.counts.stale,1);
  assert.equal(b.candidates.length,4);assert.ok(b.candidates[0].target.includes("fixture-a"));assert.equal(b.candidates[0].fit,"matched");
  assert.equal(b.candidates[0].compliance,"rule-evidence-required");
});
test("known group evidence dedupes and historical status never implies permission",t=>{
  const s=setup(t);plan(s);brief(s);group(s);
  const g=view(s).observations[0],target=g.target;
  s.tx(()=>{
    s.put(tenant,"compliance-rule",g.id,{id:g.id,target,group:g.name,account:"other-account",membership:"confirmed",permission:"allowed",intents:["recruitment"],observedAt:now-1000,historyCheckedAt:now-1000,historyConfirmed:true});
    s.put(tenant,"compliance-draft","known",{id:"known",kind:"group",target:"https://m.facebook.com/groups/FIXTURE-KNOWN",group:"Fixture known"});
    s.put(tenant,"compliance-history","old",{id:"old",target,account:"fixture-account",status:"pending"});
  });
  let b=view(s).briefs[0];assert.equal(b.candidates[0].existing,"existing-campaign-record");assert.equal(b.counts.historyHold,1);assert.equal(b.knownUnresearched[0].state,"metadata-verification-required");
  s.tx(()=>s.put(tenant,"compliance-history","old",{id:"old",target,account:"fixture-account",status:"published"}));
  b=view(s).briefs[0];assert.equal(b.candidates[0].compliance,"rule-evidence-required");
  s.tx(()=>s.put(tenant,"compliance-rule",g.id,{id:g.id,target,group:g.name,account:"fixture-account",membership:"confirmed",permission:"allowed",intents:["recruitment"],observedAt:now-1000,historyCheckedAt:now-1000,historyConfirmed:true}));
  assert.equal(view(s).briefs[0].candidates[0].compliance,"prior-rule-evidence-review-exact-draft");
});
test("company isolation and summary sanitization",t=>{
  const s=setup(t);s.tx(()=>s.createTenant("other","Other Company",actor));plan(s);brief(s);group(s);
  assert.throws(()=>brief(s,{},"other"),/current/);assert.equal(view(s,"other").observations.length,0);
  const root=groupResearchCycle(s,tenant,{name:"Group Research"},now);
  assert.equal(root.joined,0);assert.equal(root.published,0);assert.equal(root.sent,0);
  assert.ok(!JSON.stringify(root).includes("PRIVATE FIXTURE REFERENCE"));assert.ok(!JSON.stringify(root).includes("fixture-account"));
});
test("campaign manager exposes counts and only permits confirmed current research handoff",t=>{
  const s=setup(t);plan(s);
  const q=()=>s.tx(()=>queueManagerHandoff(s,tenant,{op:"campaign-manager.handoff.queue",id:planPayload.id,revision:1,phase:"group-research",confirm:true},actor,now));
  assert.equal(managerView(s,tenant,now).plans[0].research.scope,"brief-required");
  assert.throws(q,/brief/);brief(s);group(s);
  assert.equal(managerView(s,tenant,now).plans[0].research.counts.matched,1);
  const receipt=q();assert.equal(s.job(tenant,receipt.jobId).agent,"group-research");assert.equal(s.job(tenant,receipt.jobId).state,"approval");
  assert.equal(q().jobId,receipt.jobId);
});
test("actual root and four scoped children register and coordinate with Campaign Manager",async t=>{
  const s=setup(t);plan(s);brief(s);group(s);
  s.command(tenant,{op:"agent.save",id:"group-research",mode:"autonomous",paused:false},actor);
  s.tx(()=>s.enqueue(tenant,"group-research","summary",{},"fixture-research",actor));
  let n=0;for(let i=0;i<8;i++){const j=await runOnce(s,"research-fixture");if(!j)break;assert.equal(j.state,"completed");n++;}
  assert.equal(n,5);assert.equal(s.get(tenant,"summary","group-research").joined,0);
  const graph=normalizeGraph(portfolioAgentGraph(s));assert.ok(!graph.nodes.some(n=>n.id==="facebook:research"));
  const root=graph.nodes.find(n=>n.label==="Group Research"&&n.group==="agent");assert.ok(root);
  for(const name of Object.values(groupResearchSpecialists)){const child=graph.nodes.find(n=>n.label===name);assert.ok(child);assert.ok(graph.edges.some(e=>e.source===root.id&&e.target===child.id&&e.type==="delegates"));}
  assert.ok(graph.edges.some(e=>e.source==="ops:"+tenant+":campaign-manager"&&e.target===root.id&&e.type==="role"));
  for(const mode of ["Core","Galaxy","Graph"])assert.equal(Object.keys(networkLayout(graph,mode,390,270)).length,graph.nodes.length);
});
