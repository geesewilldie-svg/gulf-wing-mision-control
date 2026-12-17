import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync} from "node:fs";
import path from "node:path";
import {tmpdir} from "node:os";
import {Operations} from "../../lib/operations/store.mjs";
import {runOnce} from "../../lib/operations/worker.mjs";
import {saveManagerPlan,queueManagerHandoff,managerView,managerCycle,managerSpecialists,managerPeers} from "../../lib/operations/campaign-manager.mjs";
import {recordPerformance} from "../../lib/operations/performance-analyst.mjs";
import {portfolioAgentGraph} from "../../lib/operations/agent-graph.mjs";
import {normalizeGraph,networkLayout} from "../../public/neural-agent-network.mjs";
const tenant="gulf-wing-cohosting",actor="fixture-controller",now=Date.parse("2026-12-17T12:00:00Z");
const sample={op:"campaign-manager.plan.save",id:"fixture-campaign",revision:0,title:"Example campaign",objective:"acquisition",channel:"facebook",audienceKey:"rental-owners-fl",offerKey:"cohosting",
  startAt:"2026-12-17T09:00:00-05:00",endAt:"2026-12-18T09:00:00-05:00",status:"reviewed",goalLeads:20,goalWins:5,draftIds:[]};
process.env.NEXUS_OPERATIONS_ENV="test";
function setup(t){const s=new Operations(mkdtempSync(path.join(tmpdir(),"nexus-campaign-manager-")));t.after(()=>s.close());return s;}
const save=(s,p={},company=tenant)=>s.tx(()=>saveManagerPlan(s,company,{...sample,...p},actor,now));
const view=(s,company=tenant,at=now)=>managerView(s,company,at);
const queue=(s,p={},company=tenant,at=now)=>s.tx(()=>queueManagerHandoff(s,company,{op:"campaign-manager.handoff.queue",id:sample.id,revision:1,phase:"compliance",confirm:true,...p},actor,at));
test("exact offset, revision, goal and input guards; no live permission",t=>{
  const s=setup(t);assert.equal(view(s).counts.total,0);
  for(const bad of [{startAt:"2026-12-17T09:00:00"},{startAt:"2026-02-30T00:00:00Z"},{endAt:"2026-12-17T13:00:00Z"},{goalWins:21},{status:"active"},{budget:10},{objective:"other"}])assert.throws(()=>save(s,bad));
  const p=save(s);assert.equal(p.start,Date.parse("2026-12-17T14:00:00Z"));assert.equal(save(s).revision,1);
  assert.throws(()=>save(s,{title:"Change"}),/revision/);
  const updated=save(s,{title:"Change",revision:1});assert.equal(updated.revision,2);
  const v=view(s);assert.equal(v.plans[0].window,"upcoming");assert.equal(v.sendAuthorized,0);assert.equal(v.spendAuthorized,0);
});
test("cross-company reviewed overlap is blocked without revealing peer records; adjacent windows and draft allowed",t=>{
  const s=setup(t);s.tx(()=>s.createTenant("other","Other Company",actor));save(s,{title:"PRIVATE OTHER COMPANY PLAN"},"other");
  assert.throws(()=>save(s),e=>e.status===409&&!e.message.includes("PRIVATE"));
  const pending=save(s,{status:"draft"});assert.equal(pending.status,"draft");
  assert.throws(()=>save(s,{revision:1}),/Overlapping/);
  save(s,{revision:1,startAt:"2026-12-18T14:00:00Z",endAt:"2026-12-19T14:00:00Z"});
  assert.equal(view(s).plans.length,1);assert.ok(!JSON.stringify(view(s)).includes("PRIVATE OTHER"));
});
test("same-company overlapping draft reservations are blocked and linked drafts must belong to current company",t=>{
  const s=setup(t);s.tx(()=>s.createTenant("other","Other Company",actor));
  // This fixture tests record association only; it is not an approved posting draft.
  s.tx(()=>{s.put(tenant,"compliance-draft","fixture-draft",{id:"fixture-draft",archived:false});s.put("other","compliance-draft","other-draft",{id:"other-draft",archived:false});});
  assert.throws(()=>save(s,{draftIds:["other-draft"]}),/this company/);
  save(s,{draftIds:["fixture-draft"]});
  assert.throws(()=>save(s,{id:"second",offerKey:"different",draftIds:["fixture-draft"]}),/Overlapping/);
});
test("only reviewed due internal handoffs, explicit confirmation, independent approval and idempotency",t=>{
  const s=setup(t);save(s);
  assert.throws(()=>queue(s,{confirm:false}),/confirmation/);
  assert.throws(()=>queue(s,{revision:0}),/current/);
  assert.throws(()=>queue(s,{phase:"acquisition"},tenant,now+3*3600000),/manual-only/);
  assert.throws(()=>queue(s,{phase:"performance"}),/not due/);
  const first=queue(s);assert.equal(s.job(tenant,first.jobId).state,"approval");
  assert.equal(queue(s).jobId,first.jobId);assert.equal(first.reused,false);
  const v=view(s);assert.equal(v.plans[0].tasks.find(x=>x.phase==="compliance").receipt.jobState,"approval");
  assert.ok(!s.db.prepare("SELECT 1 FROM jobs WHERE tenant=? AND agent='client-acquisition'").get(tenant));
});
test("reuse pending company-wide internal peer work and block paused or stale plans",t=>{
  const s=setup(t);save(s);const first=queue(s);
  save(s,{id:"other-campaign",offerKey:"different"});
  const reused=queue(s,{id:"other-campaign"});assert.equal(reused.jobId,first.jobId);assert.equal(reused.reused,true);
  save(s,{revision:1,status:"paused"});assert.throws(()=>queue(s,{revision:2}),/current/);
  save(s,{id:"new-scope",offerKey:"third"});
  s.command(tenant,{op:"agent.save",id:"campaign-compliance",mode:"supervised",paused:true},actor);
  assert.throws(()=>queue(s,{id:"new-scope"}),/unavailable/);
});
test("report exact matched performance evidence and goal counts without aggregating unrelated data",t=>{
  const s=setup(t);save(s,{startAt:"2026-12-01T00:00:00Z",endAt:"2026-12-08T00:00:00Z"});
  const metrics={op:"performance.observation.record",campaignId:sample.id,channel:"facebook",account:"fixture",startDate:"2026-12-01",endDate:"2026-12-08",observedAt:"2026-12-09T12:00:00Z",source:"Fixture",reference:"PRIVATE REFERENCE",currency:"USD",verified:true,revision:0,leads:10,won:2,revenueCents:10000,spendCents:1000};
  s.tx(()=>recordPerformance(s,tenant,metrics,actor,now));
  let r=view(s).plans[0];assert.equal(r.goalProgress.leads,10);assert.equal(r.goalProgress.wins,2);assert.equal(r.evidence.performancePeriods,1);
  s.tx(()=>recordPerformance(s,tenant,{...metrics,account:"second"},actor,now));
  r=view(s).plans[0];assert.equal(r.goalProgress.leads,null);assert.equal(r.evidence.performancePeriods,2);
  const root=managerCycle(s,tenant,{name:"Manager"},now);assert.equal(root.handoffsQueued,0);assert.ok(!JSON.stringify(root).includes("PRIVATE REFERENCE"));
});
test("authorized root creates four child jobs; registered manager and peers are visible without duplicate planned node",async t=>{
  const s=setup(t);save(s);s.command(tenant,{op:"agent.save",id:"campaign-manager",mode:"autonomous",paused:false},actor);
  s.tx(()=>s.enqueue(tenant,"campaign-manager","summary",{},"fixture-manager",actor));
  let completed=0;for(let i=0;i<8;i++){const j=await runOnce(s,"manager-fixture");if(!j)break;assert.equal(j.state,"completed");completed++;}
  assert.equal(completed,5);assert.equal(s.get(tenant,"summary","campaign-manager").handoffsQueued,0);
  const g=normalizeGraph(portfolioAgentGraph(s));assert.ok(!g.nodes.some(n=>n.id==="facebook:manager"));
  const root=g.nodes.find(n=>n.label==="Campaign Manager"&&n.group==="agent");assert.ok(root);
  for(const name of Object.values(managerSpecialists)){const child=g.nodes.find(n=>n.label===name);assert.ok(child);assert.ok(g.edges.some(e=>e.source===root.id&&e.target===child.id&&e.type==="delegates"));}
  for(const peer of managerPeers)assert.ok(g.edges.some(e=>e.source===root.id&&e.target==="ops:"+tenant+":"+peer&&e.type==="role"));
  for(const mode of ["Core","Galaxy","Graph"])assert.equal(Object.keys(networkLayout(g,mode,390,270)).length,g.nodes.length);
  s.command(tenant,{op:"agent.save",id:"campaign-manager",mode:"autonomous",paused:true},actor);
  assert.throws(()=>queue(s),/Manager is not available/);
});
