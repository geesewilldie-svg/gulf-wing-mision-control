import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {Operations} from "../../lib/operations/store.mjs";
import {portfolioTenant,executiveCycle} from "../../lib/operations/quantum-executive.mjs";
import {quantumJobBlock} from "../../lib/operations/quantum-coordination.mjs";
import {adaptiveGoalContext} from "../../lib/operations/quantum-goal.mjs";
import {effectiveAgent} from "../../lib/operations/subagents.mjs";
import {portfolioAgentGraph} from "../../lib/operations/agent-graph.mjs";
import {runOnce} from "../../lib/operations/worker.mjs";
const t=portfolioTenant,actor="fixture-controller";
process.env.NEXUS_OPERATIONS_ENV="test";
const source={id:"fixture-growth",venture:"Future Ventures",title:"Private fixture growth opportunity",category:"Feasibility",owner:"Private owner",due:"",status:"Planned",notes:"Private source notes",checks:[{label:"Fixture check",done:false}]};
const seed=(s,revision=1,rows=[source])=>writeFileSync(path.join(s.ventureSourceRoot,"ventures.json"),JSON.stringify({revision,records:rows}));
function setup(ctx){const s=new Operations(mkdtempSync(path.join(tmpdir(),"nexus-executive-")));ctx.after(()=>s.close());s.tx(()=>s.createTenant(t,"Holding fixture",actor));seed(s);return s;}
const proposal=()=>({recordId:source.id,revision:1,horizonMonths:3,targetContributionCents:100000,resourceLimit:25,riskAversion:.4,candidates:[
  {key:"existing-capacity",resources:20,scenarios:[{probability:.5,revenueCents:80000,expenseCents:0},{probability:.5,revenueCents:120000,expenseCents:0}]},
  {key:"paid-expansion",resources:10,scenarios:[{probability:1,revenueCents:500000,expenseCents:10000}]},
  {key:"capacity-exceeded",resources:26,scenarios:[{probability:1,revenueCents:200000,expenseCents:0}]}
]});
const cmd=(s,op,p={},tenant=t)=>s.command(tenant,{op,tenant,...p},actor);
const prepare=(s,p=proposal(),tenant=t)=>cmd(s,"quantum.executive.preview",p,tenant).executiveContext;
const evaluation=(s,p=proposal(),c=prepare(s,p),extra={})=>cmd(s,"quantum.executive.evaluate",{executiveEvidence:{...p,checkpoint:c.checkpoint},operatorReviewed:true,...extra}).quantumIntelligence.recentRuns.find(r=>r.executiveEvidence?.checkpoint===c.checkpoint);
const jobs=s=>s.db.prepare("SELECT count(*) AS n FROM jobs").get().n;
test("deterministic financial scenarios use raw contribution and conservative $0 spend/capacity gates",ctx=>{
 const s=setup(ctx),c=prepare(s);
 assert.equal(c.source.checked,0);assert.equal(c.source.totalChecks,1);
 assert.equal(c.candidates[0].expectedContributionCents,100000);assert.equal(c.candidates[0].downsideContributionCents,80000);
 assert.equal(c.preview.candidates[0].expected,90);assert.equal(c.preview.candidates[0].targetChance,.5);
 assert.equal(c.preview.candidates[1].blockedReason,"additional-spend-blocked");
 assert.equal(c.preview.candidates[2].blockedReason,"resource-limit-exceeded");
 assert.equal(c.preview.recommendation,"existing-capacity");
 assert.equal(jobs(s),0);assert.equal(s.list(t,"quantum-run").length,0);
 assert.doesNotMatch(JSON.stringify(c),/Private source notes|Private owner|Fixture check/);
 const run=evaluation(s,proposal(),c);
 assert.equal(run.source,"executive-decision-reviewed");assert.equal(run.recommendation,"existing-capacity");
 assert.equal(run.additionalSpendLimitUsd,0);assert.equal(run.outcomeStatus,"advisory-only");
 assert.equal(jobs(s),0);assert.equal(s.list(t,"conversation").length,0);
});
test("strict monetary, resource, probability and source scope; no rounding up to target",ctx=>{
 const s=setup(ctx);
 for(const mutate of [p=>p.horizonMonths=0,p=>p.targetContributionCents=0,p=>p.candidates[0].scenarios[0].revenueCents=1.2,
  p=>p.candidates[0].scenarios[0].expenseCents=-1,p=>p.candidates[0].scenarios[0].probability=.9,p=>p.candidates[1].key=p.candidates[0].key,
  p=>p.candidates[0].resources=Infinity,p=>p.tenantOverride="other"]) {const p=proposal();mutate(p);assert.throws(()=>prepare(s,p));}
 assert.throws(()=>prepare(s,proposal(),"gulf-wing-cohosting"),/isolated Holding/);
 assert.equal(s.snapshot("gulf-wing-cohosting").quantumIntelligence.executive.sources.length,0);
 seed(s,1,[source,{...source,id:"aviation-fixture",venture:"Aviation",category:"Cabin readiness"},{...source,id:"closed-fixture",status:"Archived"}]);
 for(const id of ["aviation-fixture","closed-fixture"])assert.throws(()=>prepare(s,{...proposal(),recordId:id}),/open Holding/);
 const p=proposal();p.targetContributionCents=1e12;p.candidates[0].scenarios=[{probability:1,revenueCents:1e12-1,expenseCents:0}];
 assert.equal(prepare(s,p).preview.candidates[0].targetChance,0);
 p.candidates[0].scenarios.push({probability:0,revenueCents:0,expenseCents:1});
 assert.equal(prepare(s,p).preview.candidates[0].blockedReason,"additional-spend-blocked");
});
test("explicit review, immutable checkpoints, scope and policy; no client input bypass",ctx=>{
 const s=setup(ctx),p=proposal(),c=prepare(s,p);
 assert.throws(()=>evaluation(s,p,c,{operatorReviewed:false}),/explicitly/);
 assert.throws(()=>evaluation(s,p,c,{input:c.input}),/without replacing/);
 const changed=proposal();changed.resourceLimit=99;
 assert.throws(()=>evaluation(s,changed,c),/changed/);
 assert.throws(()=>cmd(s,"quantum.evaluate",{executiveEvidence:{...p,checkpoint:c.checkpoint},operatorReviewed:true}),/explicitly/);
 cmd(s,"agent.save",{id:"executive-growth",mode:"supervised",paused:true});
 assert.throws(()=>prepare(s,p),/permission/);
 cmd(s,"agent.save",{id:"executive-growth",mode:"supervised",paused:false});
 assert.throws(()=>evaluation(s,p,c),/changed/);
 assert.equal(s.list(t,"quantum-run").length,0);
});
test("saved venture revisions invalidate the council and adaptive planning",async ctx=>{
 const s=setup(ctx),p=proposal(),c=prepare(s,p),run=evaluation(s,p,c);
 const review=cmd(s,"quantum.coordinate",{runId:run.id}).quantumIntelligence.reviews[0];
 for(const peer of review.reviews)cmd(s,"approval.decide",{id:peer.approvalId,allow:true});
 for(let i=0;i<3;i++)assert.equal((await runOnce(s,"fixture-review")).state,"completed");
 const view=adaptiveGoalContext(s,t,run.id);assert.equal(view.resourceUnit,"staff-hours");assert.match(view.scoreMeasure,/contribution target/);
 seed(s,2,[{...source,status:"Blocked"}]);
 assert.throws(()=>evaluation(s,p,c),/changed/);
 assert.throws(()=>cmd(s,"quantum.coordinate",{runId:run.id}),/evidence changed/);
 assert.equal(s.snapshot(t).quantumIntelligence.reviews[0].status,"executive-evidence-changed");
 assert.equal(s.snapshot(t).quantumIntelligence.adaptiveGoals[0].available,false);
 assert.throws(()=>adaptiveGoalContext(s,t,run.id),/evidence changed/);
 const second=prepare(s,{...proposal(),revision:2});
 assert.notEqual(second.measurementKey,c.measurementKey);
});
test("registered advisor executes an internal summary only, with no CRM or launch actions",async ctx=>{
 const s=setup(ctx);cmd(s,"agent.save",{id:"executive-growth",mode:"autonomous",paused:false});
 evaluation(s);
 s.tx(()=>s.enqueue(t,"executive-growth","summary",{},"exec-fixture",actor));
 const job=await runOnce(s,"fixture-worker");assert.equal(job.state,"completed");
 assert.equal(job.result.state,"internal-executive-decision-review");assert.equal(job.result.launchAuthorized,0);assert.equal(job.result.handoffsQueued,0);assert.equal(jobs(s),1);
 assert.equal(job.result.decisions[0].sourceCurrent,true);
 assert.doesNotMatch(JSON.stringify(job.result),/Private fixture growth opportunity|Private source notes|Private owner/);
 const graph=portfolioAgentGraph(s);
 assert.ok(graph.edges.some(e=>e.source==="capability:quantum:executive"&&e.target==="ops:"+t+":executive-growth"));
 assert.doesNotMatch(JSON.stringify(graph),/Private fixture growth opportunity/);
 assert.equal(executiveCycle(s,"gulf-wing-cohosting",{name:"Other advisor"}).openDecisionCount,0);
 writeFileSync(path.join(s.ventureSourceRoot,"ventures.json"),"{malformed");
 assert.equal(s.snapshot(t).quantumIntelligence.executive.state,"source-unavailable");
 assert.throws(()=>prepare(s),/unavailable/);
});
