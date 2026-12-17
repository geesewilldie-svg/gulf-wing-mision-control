import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { Operations } from "../../lib/operations/store.mjs";
import { runOnce } from "../../lib/operations/worker.mjs";
import { recordPerformance,performanceView,performanceCycle,performanceSpecialists } from "../../lib/operations/performance-analyst.mjs";
import { portfolioAgentGraph } from "../../lib/operations/agent-graph.mjs";
import { normalizeGraph,networkLayout } from "../../public/neural-agent-network.mjs";
const tenant="gulf-wing-cohosting",actor="test-controller",now=Date.parse("2026-12-17T12:00:00Z");
const payload={op:"performance.observation.record",campaignId:"fixture-campaign",channel:"Facebook",account:"fixture-account",startDate:"2026-12-01",endDate:"2026-12-08",
  observedAt:"2026-12-09T12:00:00Z",source:"Fixture metrics",reference:"fixture-report-1",currency:"USD",verified:true,revision:0,
  impressions:1000,clicks:50,leads:10,won:2,revenueCents:40000,spendCents:5000,directCostCents:15000};
process.env.NEXUS_OPERATIONS_ENV="test";
function setup(t){const s=new Operations(mkdtempSync(path.join(tmpdir(),"nexus-performance-")));t.after(()=>s.close());return s;}
const save=(s,p={},company=tenant)=>s.tx(()=>recordPerformance(s,company,{...payload,...p},actor,now));
const view=(s,company=tenant)=>performanceView(s,company,now);
test("unknown, known zero and evidenced ratios are distinguished",t=>{
  const s=setup(t);assert.equal(view(s).state,"needs-campaign-evidence");
  save(s,{directCostCents:null});let r=view(s).campaigns[0];
  assert.equal(r.metrics.clickRate,.05);assert.equal(r.metrics.leadConversion,.2);assert.equal(r.metrics.costPerLeadCents,500);
  assert.equal(r.metrics.customerAcquisitionCostCents,2500);assert.equal(r.metrics.returnOnAdSpend,8);assert.equal(r.metrics.attributedCostROI,null);
  save(s,{campaignId:"zero",leads:0,won:0,revenueCents:0,spendCents:0,directCostCents:0});
  r=view(s).campaigns.find(x=>x.campaignId==="zero");assert.equal(r.metrics.leadConversion,null);assert.equal(r.metrics.returnOnAdSpend,null);assert.equal(r.metrics.attributedContributionCents,0);
});
test("attestation, complete periods, strict integer money, bounded values and coherent cohorts",t=>{
  const s=setup(t);
  for(const bad of [{verified:false},{currency:"EUR"},{endDate:"2026-12-30"},{startDate:"2026-02-30"},{observedAt:"2026-12-01"},{revenueCents:1.4},{won:11},{leads:-1},{spendCents:1e13},{unknown:1}])assert.throws(()=>save(s,bad));
  assert.equal(view(s).campaigns.length,0);
});
test("idempotency, fresh revisions, and overlapping period guard",t=>{
  const s=setup(t);const first=save(s);assert.equal(save(s).revision,1);
  assert.throws(()=>save(s,{revenueCents:45000}),/revision/);
  assert.throws(()=>save(s,{revision:1,revenueCents:45000}),/newer/);
  const second=save(s,{revision:1,observedAt:"2026-12-10T12:00:00Z",revenueCents:45000});assert.equal(second.id,first.id);assert.equal(second.revision,2);
  assert.throws(()=>save(s,{startDate:"2026-12-02",endDate:"2026-12-09",observedAt:"2026-12-10T12:00:00Z"}),/Overlapping/);
});
test("only adjacent equal periods compare; recommendations remain internal",t=>{
  const s=setup(t);save(s);save(s,{startDate:"2026-12-08",endDate:"2026-12-15",observedAt:"2026-12-16T12:00:00Z",won:1,spendCents:6000});
  const r=view(s).campaigns[0];assert.equal(r.baseline.leadConversion,.2);assert.equal(r.metrics.leadConversion,.1);
  assert.equal(r.metrics.attributedContributionCents,19000);assert.equal(r.metrics.attributedCostROI,.9048);
  assert.ok(r.recommendations.some(x=>x.includes("Conversion fell")));
  assert.ok(r.recommendations.some(x=>x.includes("Cost per lead increased")));
  save(s,{campaignId:"another",startDate:"2026-12-08",endDate:"2026-12-15",observedAt:"2026-12-16T12:00:00Z"});
  assert.equal(view(s).campaigns.find(x=>x.campaignId==="another").baseline,null);
});
test("tenant isolation, merge exclusion, recorded rather than live metrics, and specialist scope",t=>{
  const s=setup(t);s.tx(()=>s.createTenant("other","Other company",actor));save(s);
  s.tx(()=>{s.put(tenant,"lead","won",{id:"won",stage:"won",score:80,responded:true});s.put(tenant,"lead","merged",{id:"merged",stage:"won",mergedInto:"won"});s.put(tenant,"compliance-history","post",{id:"post",status:"published"});});
  const v=view(s);assert.equal(v.crm.total,1);assert.equal(v.crm.won,1);assert.equal(v.evidence.recordedOutcomes.published,1);
  assert.equal(view(s,"other").campaigns.length,0);assert.equal(view(s,"other").crm.total,0);
  const report=performanceCycle(s,tenant,{name:"Finance",parentId:"performance-analyst",taskKey:"finance"},now);
  assert.equal(report.campaigns[0].revenueCents,40000);assert.equal(report.spendAuthorized,0);
  assert.ok(!JSON.stringify(report).includes("fixture-account"));assert.ok(!JSON.stringify(report).includes("fixture-report-1"));
  assert.equal(performanceCycle(s,tenant,{name:"Unknown",parentId:"nested",taskKey:"finance"},now).campaigns,undefined);
});
test("registered parent, authorized worker, delegates, graph modes and inherited pause",async t=>{
  const s=setup(t);save(s);s.command(tenant,{op:"agent.save",id:"performance-analyst",mode:"autonomous",paused:false},actor);
  s.tx(()=>s.enqueue(tenant,"performance-analyst","summary",{},"analysis-run",actor));
  let completed=0;for(let i=0;i<8;i++){const j=await runOnce(s,"fixture-analyst");if(!j)break;assert.equal(j.state,"completed");completed++;}
  assert.equal(completed,5);const snapshot=s.snapshot(tenant);assert.equal(snapshot.performanceAnalyst.campaigns.length,1);
  assert.equal(s.get(tenant,"summary","performance-analyst").reportedPeriods,1);
  const g=normalizeGraph(portfolioAgentGraph(s));assert.ok(!g.nodes.some(n=>n.id==="facebook:analytics"));
  const root=g.nodes.find(n=>n.label==="Performance Analyst"&&n.group==="agent");assert.ok(root);
  for(const name of Object.values(performanceSpecialists)){const child=g.nodes.find(n=>n.label===name);assert.ok(child);assert.ok(g.edges.some(e=>e.source===root.id&&e.target===child.id));}
  for(const mode of ["Core","Galaxy","Graph"])assert.equal(Object.keys(networkLayout(g,mode,390,270)).length,g.nodes.length);
  s.command(tenant,{op:"agent.save",id:"performance-analyst",mode:"autonomous",paused:true},actor);
  assert.equal(portfolioAgentGraph(s).nodes.find(n=>n.id===root.id).status,"paused");
  assert.equal(s.tx(()=>s.enqueue(tenant,"performance-analyst","summary",{},"held-run",actor)).state,"blocked");
});
