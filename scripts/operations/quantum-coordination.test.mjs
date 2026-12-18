import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Operations } from "../../lib/operations/store.mjs";
import { runOnce } from "../../lib/operations/worker.mjs";
import { quantumCoordinator, quantumReviewRoles, assessQuantumRole } from "../../lib/operations/quantum-coordination.mjs";
import { portfolioAgentGraph } from "../../lib/operations/agent-graph.mjs";
import { evaluateQuantum } from "../../lib/operations/quantum-intelligence.mjs";
process.env.NEXUS_OPERATIONS_ENV="test";
const t="gulf-wing-cohosting", actor="fixture-controller",root=quantumCoordinator[0];
const input=()=>({objective:"private-fixture-scheduling",target:70,resourceLimit:4,riskAversion:0.6,candidates:[
 {key:"steady",costUsd:0,resources:2,scenarios:[{probability:.5,score:72},{probability:.5,score:84}]},
 {key:"upside",costUsd:0,resources:3,scenarios:[{probability:.25,score:40},{probability:.75,score:100}]},
 {key:"lean",costUsd:0,resources:1,scenarios:[{probability:1,score:70}]},
 {key:"paid",costUsd:1,resources:1,scenarios:[{probability:1,score:100}]},
 {key:"heavy",costUsd:0,resources:5,scenarios:[{probability:1,score:100}]}
]});
const cmd=(s,op,p={},tenant=t)=>s.command(tenant,{op,tenant,...p},actor);
const setup=ctx=>{const dir=mkdtempSync(path.join(tmpdir(),"nexus-council-"));const s=new Operations(dir);ctx.after(()=>s.close());return {s,dir};};
const evaluated=s=>cmd(s,"quantum.evaluate",{input:input()}).quantumIntelligence.recentRuns[0];
const review=(s,run)=>s.snapshot(t).quantumIntelligence.reviews.find(r=>r.runId===run.id);
const start=(s,run)=>cmd(s,"quantum.coordinate",{runId:run.id}).quantumIntelligence.reviews.find(r=>r.runId===run.id);
const approval=(s,r,allow=true)=>cmd(s,"approval.decide",{id:r.approvalId,allow});
const count=s=>s.db.prepare("SELECT count(*) AS n FROM jobs").get().n;
test("registered coordinator delegates exactly three scoped supervised jobs; repeated request is idempotent",ctx=>{
 const {s}=setup(ctx),run=evaluated(s);
 assert.equal(count(s),0);
 const q=start(s,run);
 assert.equal(q.status,"pending");assert.equal(q.reviews.length,3);assert.equal(count(s),3);
 assert.equal(q.report,null);assert.ok(q.reviews.every(r=>r.state==="approval"&&r.approvalId));
 assert.deepEqual(start(s,run).reviews.map(r=>r.jobId),q.reviews.map(r=>r.jobId));
 assert.equal(count(s),3);
 assert.equal(s.claim("fixture-worker"),null);
 const agents=s.snapshot(t).agents.filter(a=>a.rootId===root);
 assert.equal(agents.length,4);assert.ok(agents.every(a=>a.mode==="supervised"&&a.budget===0));
 const g=portfolioAgentGraph(s);
 for(const r of q.reviews){
   assert.ok(g.nodes.some(n=>n.id==="ops:"+t+":"+r.agent&&n.status==="queued"));
   assert.ok(g.edges.some(e=>e.source==="ops:"+t+":"+root&&e.target==="ops:"+t+":"+r.agent));
 }
 assert.doesNotMatch(JSON.stringify(g),/private-fixture-scheduling|steady|upside/);
});
test("worker lease and ordinary approval gate each independent specialist; report survives reopening",async ctx=>{
 const {s,dir}=setup(ctx),run=evaluated(s),q=start(s,run);
 const peer=q.reviews.find(r=>r.role==="outcomes");
 approval(s,peer);
 const j=await runOnce(s,"fixture-worker");
 assert.equal(j.agent,peer.agent);assert.equal(j.state,"completed");
 assert.equal(j.result.preferred,"upside");assert.equal(review(s,run).report,null);
 assert.equal(await runOnce(s,"fixture-worker"),null);
 for(const r of q.reviews.filter(r=>r.role!=="outcomes"))approval(s,r);
 const reopened=new Operations(dir);ctx.after(()=>reopened.close());
 await runOnce(reopened,"fixture-worker");assert.equal(review(reopened,run).report,null);
 await runOnce(reopened,"fixture-worker");
 const done=review(reopened,run);assert.equal(done.status,"completed");
 assert.equal(done.report.agreement,"tradeoffs-require-review");
 assert.equal(done.report.baselineRecommendation,"steady");
 assert.deepEqual(Object.fromEntries(done.report.votes.map(v=>[v.role,v.preferred])),{outcomes:"upside",risk:"steady",resources:"lean"});
 assert.equal(done.report.additionalSpendUsd,0);assert.equal(done.report.outcomeStatus,"advisory-only");
 assert.ok(done.report.cautions.some(c=>c.includes("risk aversion")));
 assert.ok(done.report.cautions.some(c=>c.includes("Limited attested")));
 assert.equal(count(reopened),3);assert.equal(await runOnce(reopened,"fixture-worker"),null);
 assert.equal(reopened.list(t,"conversation").length,0);
});
test("fixed sensitivity and resource audit preserve cost gates; all-ineligible review does not pick a strategy",()=>{
 const run=evaluateQuantum(input()),risk=assessQuantumRole(run,"risk"),resources=assessQuantumRole(run,"resources");
 assert.equal(risk.rankingSensitive,true);
 assert.equal(risk.sensitivity[0].preferred,"upside");assert.equal(risk.sensitivity.at(-1).preferred,"steady");
 assert.equal(risk.stress.find(x=>x.strategy==="steady").targetChance,.5);
 assert.deepEqual(resources.blocked.map(x=>x.strategy),["paid","heavy"]);
 const p=input();p.resourceLimit=0;
 for(const role of Object.keys(quantumReviewRoles))assert.equal(assessQuantumRole(evaluateQuantum(p),role).preferred,null);
});
test("forged assignment, other-company run, added budget, arbitrary scheduling and wrong agent fail closed",ctx=>{
 const {s}=setup(ctx),run=evaluated(s),q=start(s,run);
 const peer=q.reviews[0];
 assert.throws(()=>cmd(s,"job.create",{agent:peer.agent,action:"research",payload:{quantumReviewId:run.id},dedupe:"forged"}),/assigned/);
 assert.throws(()=>cmd(s,"job.create",{agent:"social",action:"research",payload:{quantumReviewId:run.id},dedupe:"forged"}),/assigned/);
 assert.throws(()=>cmd(s,"job.create",{agent:root,action:"research",payload:{channel:"channel-0"},dedupe:"forged"}),/assigned/);
 assert.throws(()=>cmd(s,"job.create",{agent:peer.agent,action:"research",payload:{quantumReviewId:run.id,execute:true},dedupe:"forged"}),/exact/);
 assert.throws(()=>cmd(s,"schedule.save",{agent:peer.agent,minutes:15,enabled:true,payload:{quantumReviewId:run.id}}),/specific saved evaluation/);
 assert.throws(()=>cmd(s,"quantum.coordinate",{runId:run.id,budgetUsd:10}),/only a saved/);
 cmd(s,"tenant.create",{id:"fixture-other",name:"Fixture other"});
 assert.throws(()=>cmd(s,"quantum.coordinate",{runId:run.id},"fixture-other"),/not found/);
 assert.equal(s.snapshot("fixture-other").quantumIntelligence.reviews.length,0);
 assert.equal(count(s),3);
});
test("denial prevents combined report without pretending remaining work succeeded",async ctx=>{
 const {s}=setup(ctx),run=evaluated(s),q=start(s,run);
 approval(s,q.reviews[0],false);
 for(const r of q.reviews.slice(1))approval(s,r);
 await runOnce(s,"fixture-worker");await runOnce(s,"fixture-worker");
 const after=review(s,run);
 assert.equal(after.status,"incomplete");assert.equal(after.report,null);
 assert.equal(after.reviews.filter(r=>r.state==="completed").length,2);
});
test("policy change after an autonomous job is queued blocks every remaining peer",async ctx=>{
 const {s}=setup(ctx);
 cmd(s,"agent.save",{id:root,mode:"autonomous",paused:false});
 const run=evaluated(s),q=start(s,run);
 assert.ok(q.reviews.every(x=>x.state==="queued"));
 await runOnce(s,"fixture-worker");
 cmd(s,"agent.save",{id:root,mode:"autonomous",paused:true});
 assert.equal(await runOnce(s,"fixture-worker"),null);
 cmd(s,"agent.save",{id:root,mode:"autonomous",paused:false});
 assert.equal(await runOnce(s,"fixture-worker"),null);
 assert.equal(review(s,run).status,"policy-changed-or-expired");
 assert.equal(review(s,run).report,null);
});
test("emergency stop/release revokes pending reviews and stale job leases",ctx=>{
 const {s}=setup(ctx);
 cmd(s,"agent.save",{id:root,mode:"autonomous",paused:false});
 const run=evaluated(s);start(s,run);
 const j=s.claim("fixture-worker");assert.ok(j);
 cmd(s,"pause",{global:true,paused:true});cmd(s,"pause",{global:true,paused:false});
 assert.throws(()=>s.execute(j),/Lease expired/);
 const q=review(s,run);
 assert.equal(q.status,"policy-changed-or-expired");assert.equal(q.report,null);assert.ok(q.reviews.every(r=>r.state==="blocked"));
});
test("research permission and company budget gate registration and start",ctx=>{
 const {s}=setup(ctx),run=evaluated(s);
 s.tx(()=>s.put(t,"tenant","profile",{...s.tenant(t),allowedActions:["summary"]}));
 assert.throws(()=>start(s,run),/research permission/);assert.equal(count(s),0);
 s.tx(()=>s.put(t,"tenant","profile",{...s.tenant(t),allowedActions:["research"],budget:10}));
 assert.throws(()=>start(s,run),/zero-cost/);assert.equal(count(s),0);
});
