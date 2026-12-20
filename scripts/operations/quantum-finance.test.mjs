import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {Operations} from "../../lib/operations/store.mjs";
import {financeCycle} from "../../lib/operations/quantum-finance.mjs";
import {adaptiveGoalContext} from "../../lib/operations/quantum-goal.mjs";
import {portfolioAgentGraph} from "../../lib/operations/agent-graph.mjs";
import {runOnce} from "../../lib/operations/worker.mjs";
const t="gulf-wing-cohosting",actor="fixture-controller";
process.env.NEXUS_OPERATIONS_ENV="test";
const setup=ctx=>{const s=new Operations(mkdtempSync(path.join(tmpdir(),"nexus-finance-")));ctx.after(()=>s.close());s.tx(()=>s.createTenant("finance-other","Other fixture",actor));return s;};
const cmd=(s,op,p={},tenant=t)=>s.command(tenant,{op,tenant,...p},actor);
const report=(change={})=>({startDate:"2024-01-01",endDate:"2024-02-01",observedAt:"2024-02-02T12:00:00Z",basis:"accrual",currency:"USD",
 sourceRef:"private-financial-reference",verified:true,revision:0,revenueCents:500000,directCostCents:150000,overheadCents:100000,
 cashCents:500000,reserveCents:200000,unreservedCommitmentsCents:50000,...change});
const save=(s,p=report(),tenant=t)=>cmd(s,"finance.period.record",p,tenant).quantumIntelligence.finance;
const latest=s=>s.snapshot(t).quantumIntelligence.finance.reports[0];
const plan=r=>({recordId:r.id,revision:r.revision,horizonMonths:3,targetImprovementCents:100000,resourceLimit:20,riskAversion:.4,candidates:[
 {key:"existing-capacity",resources:15,scenarios:[{probability:.5,revenueChangeCents:80000,costSavingsCents:30000,additionalExpenseCents:0,capitalOutlayCents:0},{probability:.5,revenueChangeCents:-10000,costSavingsCents:30000,additionalExpenseCents:0,capitalOutlayCents:0}]},
 {key:"paid-equipment",resources:10,scenarios:[{probability:1,revenueChangeCents:100000,costSavingsCents:80000,additionalExpenseCents:0,capitalOutlayCents:10000}]},
 {key:"paid-operating",resources:1,scenarios:[{probability:1,revenueChangeCents:400000,costSavingsCents:300000,additionalExpenseCents:10000,capitalOutlayCents:0}]},
 {key:"over-capacity",resources:21,scenarios:[{probability:1,revenueChangeCents:200000,costSavingsCents:20000,additionalExpenseCents:0,capitalOutlayCents:0}]}
]});
const preview=(s,p=plan(latest(s)),tenant=t)=>cmd(s,"quantum.finance.preview",p,tenant).financeContext;
const evaluate=(s,p=plan(latest(s)),c=preview(s,p),extra={})=>cmd(s,"quantum.finance.evaluate",{operatorReviewed:true,financeEvidence:{...p,checkpoint:c.checkpoint},...extra}).quantumIntelligence.recentRuns.find(r=>r.financeEvidence?.checkpoint===c.checkpoint);
const count=s=>s.db.prepare("SELECT count(*) AS n FROM jobs").get().n;
test("reported period metrics remain separate from cash, forecast, quote and campaign totals",ctx=>{
 const s=setup(ctx);assert.equal(s.snapshot(t).quantumIntelligence.finance.state,"needs-report");
 const v=save(s),r=v.reports[0];assert.equal(r.operatingContributionCents,250000);assert.equal(r.operatingMarginPercent,50);assert.equal(r.cashHeadroomCents,250000);assert.equal(v.budgetUsd,0);
 assert.equal(s.snapshot("finance-other").quantumIntelligence.finance.count,0);
 assert.equal(financeCycle(s,"finance-other",{name:"Other"}).latest,null);
 const next=save(s,report({startDate:"2024-02-01",endDate:"2024-03-03",observedAt:"2024-03-04T12:00:00Z",revenueCents:0,cashCents:100000})); // leap-year February plus two days = 31
 assert.equal(next.reports[0].operatingContributionCents,-250000);assert.equal(next.reports[0].operatingMarginPercent,null);
 assert.equal(next.reports[0].cashHeadroomCents,-150000);assert.equal(next.comparison.contributionChangeCents,-500000);
 assert.equal(count(s),0);
});
test("completed non-overlapping periods, exact cents, explicit attestation and revision guard",ctx=>{
 const s=setup(ctx);
 for(const change of [{verified:false},{currency:"EUR"},{revenueCents:null},{revenueCents:1.2},{cashCents:-1},{startDate:"2024-02-30"},{observedAt:"2023-01-01T00:00:00Z"},{endDate:"2099-01-01"},{basis:"unknown"},{revision:1},{sourceRef:"bank account with spaces"},{transfer:true}])
   assert.throws(()=>save(s,report(change)));
 const a=save(s).reports[0];
 assert.throws(()=>save(s,report({startDate:"2024-01-02"})),/overlap/);
 assert.throws(()=>save(s,report({revenueCents:100})),/revision/);
 assert.throws(()=>save(s,report({revision:1,revenueCents:100})),/newer/);
 const b=save(s,report({revision:1,revenueCents:100,observedAt:"2024-02-03T12:00:00Z"})).reports[0];
 assert.equal(a.id,b.id);assert.equal(b.revision,2);
});
test("allocation scoring, downside, all gross outlays, no funded or capacity bypass",ctx=>{
 const s=setup(ctx);const r=save(s).reports[0],p=plan(r),c=preview(s,p);
 assert.equal(c.candidates[0].expectedImprovementCents,65000);assert.equal(c.candidates[0].downsideImprovementCents,20000);
 assert.equal(c.preview.candidates[0].expected,60);assert.equal(c.preview.candidates[1].blockedReason,"additional-spend-blocked");
 assert.equal(c.preview.candidates[2].blockedReason,"additional-spend-blocked");assert.equal(c.preview.candidates[3].blockedReason,"resource-limit-exceeded");
 assert.equal(c.preview.recommendation,"existing-capacity");assert.doesNotMatch(JSON.stringify(c),/private-financial-reference/);
 assert.equal(count(s),0);
 const run=evaluate(s,p,c);assert.equal(run.source,"finance-allocation-reviewed");assert.equal(run.recommendation,"existing-capacity");assert.equal(run.outcomeStatus,"advisory-only");
 assert.equal(run.additionalSpendLimitUsd,0);assert.equal(count(s),0);
 p.candidates[0].scenarios.push({probability:0,revenueChangeCents:0,costSavingsCents:0,additionalExpenseCents:0,capitalOutlayCents:1});
 assert.equal(preview(s,p).preview.candidates[0].blockedReason,"additional-spend-blocked");
 assert.throws(()=>preview(s,p,"finance-other"),/not found/);
});
test("reviewed checkpoint, invalid assumptions and policy stop",ctx=>{
 const s=setup(ctx),r=save(s).reports[0],p=plan(r),c=preview(s,p);
 assert.throws(()=>evaluate(s,p,c,{operatorReviewed:false}),/explicitly/);
 assert.throws(()=>evaluate(s,p,c,{input:c.input}),/without replacing/);
 assert.throws(()=>evaluate(s,{...p,resourceLimit:30},c),/changed/);
 for(const mutate of [x=>x.targetImprovementCents=0,x=>x.candidates[0].scenarios[0].costSavingsCents=-5,x=>x.candidates[0].scenarios[0].probability=.2,x=>x.candidates[0].scenarios[0].revenueChangeCents=.1,x=>x.candidates[0].scenarios[0].capitalOutlayCents=-1,x=>x.candidates[0].resources=Infinity]){let v=plan(r);mutate(v);assert.throws(()=>preview(s,v));}
 cmd(s,"agent.save",{id:"financial-management",mode:"supervised",paused:true});
 assert.throws(()=>preview(s,p),/permission/);
 cmd(s,"agent.save",{id:"financial-management",mode:"supervised",paused:false});
 assert.throws(()=>evaluate(s,p,c),/changed/);
});
test("corrections and more recent periods invalidate reviews and adaptive goals",async ctx=>{
 const s=setup(ctx),r=save(s).reports[0],p=plan(r),run=evaluate(s,p);
 const review=cmd(s,"quantum.coordinate",{runId:run.id}).quantumIntelligence.reviews[0];
 for(const peer of review.reviews)cmd(s,"approval.decide",{id:peer.approvalId,allow:true});
 for(let i=0;i<3;i++)assert.equal((await runOnce(s,"fixture-review")).state,"completed");
 assert.match(adaptiveGoalContext(s,t,run.id).scoreMeasure,/operating improvement/);
 save(s,report({revision:1,cashCents:200000,observedAt:"2024-02-03T12:00:00Z"}));
 assert.throws(()=>cmd(s,"quantum.coordinate",{runId:run.id}),/Financial report evidence changed/);
 assert.equal(s.snapshot(t).quantumIntelligence.reviews[0].status,"financial-evidence-changed");
 assert.equal(s.snapshot(t).quantumIntelligence.adaptiveGoals[0].available,false);
 assert.throws(()=>adaptiveGoalContext(s,t,run.id),/Financial report evidence changed/);
 const corrected=latest(s),second=evaluate(s,plan(corrected));
 save(s,report({startDate:"2024-02-01",endDate:"2024-03-01",observedAt:"2024-03-02T12:00:00Z"}));
 assert.throws(()=>preview(s,plan(corrected)),/latest completed/);
 assert.throws(()=>cmd(s,"quantum.coordinate",{runId:second.id}),/Financial report evidence changed/);
});
test("registered finance advisor internal summary and sanitized neural graph, no transfers or downstream jobs",async ctx=>{
 const s=setup(ctx);save(s);evaluate(s);
 cmd(s,"agent.save",{id:"financial-management",mode:"autonomous",paused:false});
 s.tx(()=>s.enqueue(t,"financial-management","summary",{},"finance-fixture",actor));
 const job=await runOnce(s,"fixture-worker");assert.equal(job.state,"completed");assert.equal(job.result.state,"internal-financial-review");
 assert.equal(job.result.latest.operatingContributionCents,250000);assert.equal(job.result.transfersAuthorized,0);assert.equal(job.result.spendAuthorized,0);assert.equal(count(s),1);
 assert.doesNotMatch(JSON.stringify(job.result),/private-financial-reference/);
 const g=portfolioAgentGraph(s);assert.ok(g.edges.some(e=>e.source==="capability:quantum:finance"&&e.target==="ops:"+t+":financial-management"));
 assert.doesNotMatch(JSON.stringify(g),/private-financial-reference|250000|existing-capacity/);
});
