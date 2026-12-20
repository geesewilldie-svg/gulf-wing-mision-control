import { test, expect } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Operations } from "../lib/operations/store.mjs";
import { runOnce } from "../lib/operations/worker.mjs";
import { createQuantumGoalTask, executeQuantumGoalTask } from "../lib/server/quantum-goal-task";
import { createTask, changeTask, claimNext, setPolicy, snapshot } from "../lib/server/foundation/store";
import { coordinatorTick } from "../lib/server/foundation/coordinator";
import { workMemoryContext } from "../lib/server/work-memory-context";
const tenant="gulf-wing-cohosting";
async function isolated(fn:(s:Operations)=>Promise<void>) {
  const dir=await mkdtemp(path.join(tmpdir(),"nexus-quantum-task-"));
  const previous=process.env.GW_SYNC_DATA_DIR,env=process.env.NEXUS_OPERATIONS_ENV;
  process.env.GW_SYNC_DATA_DIR=dir;process.env.NEXUS_OPERATIONS_ENV="test";
  const s=new Operations(dir);
  try{await fn(s);}finally{
    s.close();
    if(previous===undefined)delete process.env.GW_SYNC_DATA_DIR;else process.env.GW_SYNC_DATA_DIR=previous;
    if(env===undefined)delete process.env.NEXUS_OPERATIONS_ENV;else process.env.NEXUS_OPERATIONS_ENV=env;
    await rm(dir,{recursive:true,force:true});
  }
}
function cmd(s:Operations,op:string,fields:Record<string,unknown>={}){
  return s.command(tenant,{op,tenant,...fields},"fixture-controller");
}
async function prepared(s:Operations){
  cmd(s,"agent.save",{id:"quantum-coordinator",mode:"autonomous",paused:false});
  const run=cmd(s,"quantum.evaluate",{input:{objective:"adaptive-fixture",target:70,resourceLimit:4,riskAversion:.6,candidates:[
    {key:"steady",costUsd:0,resources:2,scenarios:[{probability:.5,score:72},{probability:.5,score:84}]},
    {key:"lean",costUsd:0,resources:1,scenarios:[{probability:1,score:70}]},
    {key:"paid",costUsd:1,resources:1,scenarios:[{probability:1,score:100}]}
  ]}}).quantumIntelligence.recentRuns[0];
  cmd(s,"quantum.coordinate",{runId:run.id});
  for(let i=0;i<3;i++)await runOnce(s,"fixture-worker");
  return run.id;
}
const checkpoint=(s:Operations,runId:string)=>s.snapshot(tenant).quantumIntelligence.adaptiveGoals.find((v:any)=>v.runId===runId).checkpoint;
function make(s:Operations,runId:string){
  return createQuantumGoalTask(tenant,{op:"quantum.goal.task",tenant,runId,scope:"Co-hosting",checkpoint:checkpoint(s,runId)}).goalTaskId;
}
function outcome(s:Operations,runId:string){
  cmd(s,"quantum.feedback",{runId,strategy:"steady",actualScore:55,evidenceRef:"private-fixture-record",operatorVerified:true});
}
const stored=(id:string)=>snapshot().tasks.find(t=>t.id===id)!;
const queue=(id:string)=>changeTask({id,revision:stored(id).revision,action:"queue"});
const noModel=async()=>{throw Error("Quantum task must not use the model worker");};
test("Foundation claims and completes immutable adaptive tasks; new evidence creates a distinct revision",async()=>isolated(async s=>{
  const runId=await prepared(s);
  expect(()=>createTask({mode:"quantum",scope:"Co-hosting",request:"forged task"})).toThrow(/reviewed evaluation/);
  const first=make(s,runId);
  expect(make(s,runId)).toBe(first);
  expect(stored(first).state).toBe("accepted");
  expect(stored(first).mode).toBe("quantum");
  expect(()=>changeTask({id:first,revision:0,action:"steer",request:"alter binding"})).toThrow(/fresh adaptive task/);
  expect(()=>changeTask({id:first,revision:0,action:"queue",allowWorker:true})).toThrow(/development tasks/);
  queue(first);await coordinatorTick(noModel);
  const original=stored(first);
  expect(original.state).toBe("completed");
  expect(original.output).toContain("Recommended next validation focus: steady");
  expect(original.output).toContain("New matching attested outcomes since evaluation: 0");
  outcome(s,runId);
  const revised=make(s,runId);expect(revised).not.toBe(first);expect(make(s,runId)).toBe(revised);
  queue(revised);await coordinatorTick(noModel);
  expect(stored(revised).state).toBe("completed");
  expect(stored(revised).output).toContain("Recommended next validation focus: lean (validate-alternative)");
  expect(stored(revised).output).toContain("90.9%");
  expect(stored(revised).output).toContain("paid: additional-spend-blocked");
  expect(stored(revised).output).not.toContain("private-fixture-record");
  expect(stored(first).output).toBe(original.output);
  expect(snapshot().skills).toHaveLength(0);
  expect(workMemoryContext("Co-hosting","adaptive-fixture").records).toHaveLength(0);
}));
test("changed checkpoints, owner policy and emergency stop invalidate queued adaptive work",async()=>isolated(async s=>{
  const runId=await prepared(s),old=checkpoint(s,runId),first=make(s,runId);
  outcome(s,runId);
  expect(()=>createQuantumGoalTask(tenant,{runId,scope:"Co-hosting",checkpoint:old})).toThrow(/context changed/);
  queue(first);await coordinatorTick(noModel);
  expect(stored(first).state).toBe("failed");expect(stored(first).output).toBe("");
  expect(stored(first).reason).toContain("fresh adaptive task");
  const second=make(s,runId);
  setPolicy({revision:snapshot().policy.revision,enabled:false});
  expect(()=>queue(second)).toThrow(/paused/);
  setPolicy({revision:snapshot().policy.revision,enabled:true});
  queue(second);await coordinatorTick(noModel);
  expect(stored(second).state).toBe("failed");expect(stored(second).output).toBe("");
  const third=make(s,runId);queue(third);
  cmd(s,"pause",{global:true,paused:true});cmd(s,"pause",{global:true,paused:false});
  await coordinatorTick(noModel);expect(stored(third).state).toBe("failed");expect(stored(third).output).toBe("");
}));
test("cancellation, scope validation and cross-company lookup fail closed",async()=>isolated(async s=>{
  const runId=await prepared(s),view=checkpoint(s,runId);
  cmd(s,"tenant.create",{id:"other-fixture",name:"Other fixture"});
  expect(()=>createQuantumGoalTask("other-fixture",{runId,scope:"Co-hosting",checkpoint:view})).toThrow(/not found/);
  expect(()=>createQuantumGoalTask(tenant,{runId,scope:"invented",checkpoint:view})).toThrow(/workspace/);
  expect(()=>createQuantumGoalTask(tenant,{runId,scope:"Co-hosting",checkpoint:view,allowWorker:true})).toThrow(/only/);
  const first=make(s,runId);queue(first);
  const claimed=claimNext()!;expect(claimed.id).toBe(first);
  changeTask({id:first,revision:claimed.revision,action:"cancel"});
  expect(()=>executeQuantumGoalTask(claimed)).toThrow();
  expect(stored(first).state).toBe("cancelled");expect(stored(first).output).toBe("");
}));
