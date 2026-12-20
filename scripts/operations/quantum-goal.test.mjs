import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Operations } from "../../lib/operations/store.mjs";
import { runOnce } from "../../lib/operations/worker.mjs";
import { evaluateQuantum } from "../../lib/operations/quantum-intelligence.mjs";
import { assessAdaptiveGoal, adaptiveGoalContext, formatAdaptiveArtifact } from "../../lib/operations/quantum-goal.mjs";
process.env.NEXUS_OPERATIONS_ENV="test";
const tenant="gulf-wing-cohosting",actor="fixture-controller";
const input=()=>({objective:"adaptive-fixture",target:70,resourceLimit:4,riskAversion:.6,candidates:[
  {key:"steady",costUsd:0,resources:2,scenarios:[{probability:.5,score:72},{probability:.5,score:84}]},
  {key:"lean",costUsd:0,resources:1,scenarios:[{probability:1,score:70}]},
  {key:"paid",costUsd:1,resources:1,scenarios:[{probability:1,score:100}]},
  {key:"heavy",costUsd:0,resources:5,scenarios:[{probability:1,score:100}]}
]});
const report={cautions:["Prior peer review used scenario assumptions."],agreement:"tradeoffs-require-review",votes:[]};
const feedback=(overrides={})=>({id:"observation-1",objective:"adaptive-fixture",strategy:"steady",target:70,
  actualScore:55,success:false,measurementKey:null,provenance:"operator-attested",evidenceRef:"private-fixture-reference",...overrides});
test("matching new outcomes redirect the next validation focus without rewriting baseline or spending",()=>{
  const run={...evaluateQuantum(input()),source:"controller-input",measurementKey:null};
  const before=assessAdaptiveGoal(run,report,[]);
  assert.equal(before.baseline,"steady");assert.equal(before.focus,"steady");
  const after=assessAdaptiveGoal(run,report,[feedback()]);
  assert.equal(after.baseline,"steady");assert.equal(after.confidenceLeader,"lean");
  assert.equal(after.focus,"lean");assert.equal(after.disposition,"validate-alternative");assert.equal(after.newOutcomes,1);
  assert.equal(after.alternatives.find(c=>c.strategy==="steady").currentChance,.909091);
  assert.deepEqual(after.blocked.map(c=>c.strategy),["paid","heavy"]);
  assert.equal(after.additionalSpendUsd,0);assert.equal(after.outcomeStatus,"advisory-only");
  assert.doesNotMatch(JSON.stringify(after),/private-fixture-reference/);
  assert.equal(run.recommendation,"steady");
});
test("wrong objective, target, measurement, strategy or unattested observations do not change calibration",()=>{
  const run={...evaluateQuantum(input()),measurementKey:"measure-a"};
  const result=assessAdaptiveGoal(run,report,[
    feedback({measurementKey:"measure-b"}),feedback({id:"2",measurementKey:"measure-a",objective:"other"}),
    feedback({id:"3",measurementKey:"measure-a",target:80}),feedback({id:"4",measurementKey:"measure-a",strategy:"paid"}),
    feedback({id:"5",measurementKey:"measure-a",provenance:"unverified"}),feedback({id:"6",measurementKey:"measure-a",actualScore:95})
  ]);
  assert.equal(result.newOutcomes,0);assert.equal(result.focus,"steady");
});
test("no eligible alternative produces a feasibility warning, never a costly recommendation",()=>{
  const p=input();p.resourceLimit=0;const result=assessAdaptiveGoal(evaluateQuantum(p),report,[]);
  assert.equal(result.focus,null);assert.equal(result.disposition,"no-eligible-strategy");assert.equal(result.alternatives.length,0);
});
test("completed peer review, evidence and policy form a stable company-scoped checkpoint",async ctx=>{
  const s=new Operations(mkdtempSync(path.join(tmpdir(),"nexus-adaptive-fixture-")));ctx.after(()=>s.close());
  const cmd=(op,p={})=>s.command(tenant,{op,tenant,...p},actor);
  const run=cmd("quantum.evaluate",{input:input()}).quantumIntelligence.recentRuns[0];
  assert.throws(()=>adaptiveGoalContext(s,tenant,run.id),/Complete the specialist review/);
  cmd("agent.save",{id:"quantum-coordinator",mode:"autonomous",paused:false});
  cmd("quantum.coordinate",{runId:run.id});
  assert.throws(()=>adaptiveGoalContext(s,tenant,run.id),/Complete the specialist review/);
  for(let i=0;i<3;i++)await runOnce(s,"fixture-worker");
  const first=adaptiveGoalContext(s,tenant,run.id);
  assert.equal(first.available,true);assert.equal(s.snapshot(tenant).quantumIntelligence.adaptiveGoals[0].checkpoint,first.checkpoint);
  cmd("quantum.feedback",{runId:run.id,strategy:"steady",actualScore:55,evidenceRef:"private-fixture-reference",operatorVerified:true});
  const next=adaptiveGoalContext(s,tenant,run.id);
  assert.notEqual(next.checkpoint,first.checkpoint);assert.equal(next.focus,"lean");
  assert.equal(adaptiveGoalContext(s,tenant,run.id).checkpoint,next.checkpoint);
  assert.doesNotMatch(formatAdaptiveArtifact({...next,tenant}),/private-fixture-reference/);
  assert.match(formatAdaptiveArtifact({...next,tenant}),/Recommended next validation focus: lean/);
  cmd("tenant.create",{id:"other-company",name:"Other company"});
  assert.throws(()=>adaptiveGoalContext(s,"other-company",run.id),/not found/);
  cmd("pause",{global:true,paused:true});
  assert.throws(()=>adaptiveGoalContext(s,tenant,run.id),/paused/);
  assert.equal(adaptiveGoalContext(s,tenant,run.id,false).available,false);
  cmd("pause",{global:true,paused:false});
  assert.notEqual(adaptiveGoalContext(s,tenant,run.id).checkpoint,next.checkpoint);
});
