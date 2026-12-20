import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { evaluateQuantum } from "../../lib/operations/quantum-intelligence.mjs";
import { Operations } from "../../lib/operations/store.mjs";
import { portfolioAgentGraph } from "../../lib/operations/agent-graph.mjs";
import { normalizeGraph, networkLayout } from "../../public/neural-agent-network.mjs";

const tenant="gulf-wing-cohosting", actor="fixture-controller";
process.env.NEXUS_OPERATIONS_ENV="test";
const input = () => ({objective:"crew-scheduling", target:70, resourceLimit:4,riskAversion:0.4,candidates:[
  {key:"stable",costUsd:0,resources:2,scenarios:[{probability:0.5,score:72},{probability:0.5,score:84}]},
  {key:"volatile",costUsd:0,resources:3,scenarios:[{probability:0.5,score:40},{probability:0.5,score:100}]},
  {key:"paid",costUsd:1,resources:1,scenarios:[{probability:1,score:100}]},
  {key:"too-heavy",costUsd:0,resources:5,scenarios:[{probability:1,score:100}]}
]});
function setup(t) {
  const store=new Operations(mkdtempSync(path.join(tmpdir(),"nexus-quantum-fixture-")));
  t.after(()=>store.close());return store;
}
const cmd=(s,op,fields={},company=tenant)=>s.command(company,{op,tenant:company,...fields},actor);
test("exact scenario simulation, risk ranking and zero-spend/resource gates",()=>{
  const result=evaluateQuantum(input());
  assert.deepEqual(result,evaluateQuantum(input()));
  assert.equal(result.recommendation,"stable");
  assert.deepEqual(result.ranking,["stable","volatile"]);
  assert.equal(result.candidates[0].expected,78);
  assert.equal(result.candidates[0].uncertainty,6);
  assert.equal(result.candidates[0].targetChance,1);
  assert.equal(result.candidates[0].utility,75.6);
  assert.equal(result.candidates[1].targetChance,0.5);
  assert.equal(result.candidates[2].blockedReason,"additional-spend-blocked");
  assert.equal(result.candidates[3].blockedReason,"resource-limit-exceeded");
  assert.equal(result.outcomeStatus,"advisory-only");
  for(const path of Object.values(result.pathways))assert.deepEqual(path,["stable","volatile"]);
});
test("no eligible candidate means no recommendation; risk and expected paths can disagree",()=>{
  let p=input();p.resourceLimit=0;
  assert.equal(evaluateQuantum(p).recommendation,null);
  p=input();p.candidates[1].scenarios=[{probability:0.25,score:40},{probability:0.75,score:100}];
  assert.equal(evaluateQuantum(p).pathways.expectedOutcome[0],"volatile");
  assert.equal(evaluateQuantum(p).recommendation,"stable");
  p.riskAversion=0;assert.equal(evaluateQuantum(p).recommendation,"volatile");
});
test("reject invalid, oversized and unbounded inputs, including invalid cost claims",()=>{
  for(const mutate of [
    p=>p.candidates[0].costUsd=-1,p=>p.candidates[0].costUsd="0",p=>p.riskAversion=NaN,
    p=>p.candidates[0].scenarios[0].probability=0.2,p=>p.candidates[0].scenarios[0].score=101,
    p=>p.candidates[1].key=p.candidates[0].key,p=>p.budgetUsd=100,
    p=>p.candidates=Array(13).fill(p.candidates[0]),p=>p.candidates[0].scenarios=Array(17).fill({probability:1/17,score:50})
  ]) {const p=input();mutate(p);assert.throws(()=>evaluateQuantum(p));}
});
test("Mission Control command persists an advisory result without external jobs",t=>{
  const s=setup(t),before=s.db.prepare("SELECT count(*) AS n FROM jobs").get().n;
  const snapshot=cmd(s,"quantum.evaluate",{input:input()});
  assert.equal(snapshot.quantumIntelligence.runCount,1);
  assert.equal(snapshot.quantumIntelligence.recentRuns[0].recommendation,"stable");
  assert.equal(snapshot.quantumIntelligence.budgetUsd,0);
  assert.equal(s.db.prepare("SELECT count(*) AS n FROM jobs").get().n,before);
  assert.ok(snapshot.audit.some(a=>a.type==="quantum.evaluated"));
  assert.throws(()=>cmd(s,"quantum.evaluate",{input:input(),execute:true}),/Unsupported/);
  assert.equal(s.snapshot(tenant).quantumIntelligence.runCount,1);
});
test("attested actual outcomes calibrate matching strategies, prevent duplicates and isolate companies",t=>{
  const s=setup(t);
  const run=cmd(s,"quantum.evaluate",{input:input()}).quantumIntelligence.recentRuns[0];
  const feedback={runId:run.id,strategy:"stable",actualScore:55,evidenceRef:"observed-fixture-1",operatorVerified:true};
  assert.throws(()=>cmd(s,"quantum.feedback",{...feedback,operatorVerified:false}),/attest/);
  assert.throws(()=>cmd(s,"quantum.feedback",{...feedback,strategy:"paid"}),/eligible/);
  const saved=cmd(s,"quantum.feedback",feedback).quantumIntelligence;
  assert.equal(saved.recentFeedback[0].actualScore,55);
  assert.equal(saved.recentFeedback[0].strategy,"stable");
  assert.equal(saved.recentFeedback[0].success,false);
  assert.doesNotMatch(JSON.stringify(saved), /observed-fixture-1/);
  assert.throws(()=>cmd(s,"quantum.feedback",feedback),/already/);
  const next=cmd(s,"quantum.evaluate",{input:input()}).quantumIntelligence.recentRuns.find(r=>r.id!==run.id);
  assert.equal(next.candidates[0].observedTrials,1);
  assert.equal(next.candidates[0].calibratedTargetChance,0.909091);
  assert.throws(()=>cmd(s,"quantum.feedback",{...feedback,runId:next.id}),/already/);
  assert.equal(next.candidates[1].observedTrials,0);
  s.tx(()=>s.createTenant("fixture-company","Fixture Company",actor));
  assert.throws(()=>cmd(s,"quantum.feedback",feedback,"fixture-company"),/not found/);
  const other=cmd(s,"quantum.evaluate",{input:input()},"fixture-company").quantumIntelligence;
  assert.deepEqual(other.recentFeedback,[]);
  assert.equal(other.feedbackCount,0);assert.equal(other.recentRuns[0].candidates[0].observedTrials,0);
});
test("tenant pause, zero-dollar policy and research permission remain authoritative",t=>{
  const s=setup(t);
  s.tx(()=>s.put(tenant,"tenant","profile",{...s.tenant(tenant),allowedActions:["summary"]}));
  assert.throws(()=>cmd(s,"quantum.evaluate",{input:input()}),/research permission/);
  s.tx(()=>s.put(tenant,"tenant","profile",{...s.tenant(tenant),allowedActions:["research"],budget:1}));
  assert.throws(()=>cmd(s,"quantum.evaluate",{input:input()}),/zero-cost/);
  s.tx(()=>s.put(tenant,"tenant","profile",{...s.tenant(tenant),budget:0,paused:true}));
  assert.throws(()=>cmd(s,"quantum.evaluate",{input:input()}),/paused/);
  assert.equal(s.snapshot(tenant).quantumIntelligence.runCount,0);
});
test("Core, Galaxy, Graph use the compiled capability, without leaking inputs or claiming workers",t=>{
  const s=setup(t);
  cmd(s,"quantum.evaluate",{input:input()});
  const graph=normalizeGraph(portfolioAgentGraph(s));
  const nodes=graph.nodes.filter(n=>n.id.startsWith("capability:quantum"));
  assert.equal(nodes.length,10);
  assert.ok(nodes.every(n=>n.status==="available"));
  assert.ok(graph.edges.some(e=>e.source==="core"&&e.target==="capability:quantum"&&e.type==="available"));
  for(const mode of ["Core","Galaxy","Graph"])for(const [w,h] of [[1920,1080],[390,270]]) {
    const position=networkLayout(graph,mode,w,h);
    for(const n of nodes)assert.ok(position[n.id]&&Number.isFinite(position[n.id].x)&&Number.isFinite(position[n.id].y));
  }
  assert.doesNotMatch(JSON.stringify(graph),/crew-scheduling|observed-fixture-1/);
  s.db.prepare("UPDATE settings SET value='true' WHERE key='emergency'").run();
  assert.ok(portfolioAgentGraph(s).nodes.filter(n=>n.id.startsWith("capability:quantum")).every(n=>n.status==="paused"));
});
