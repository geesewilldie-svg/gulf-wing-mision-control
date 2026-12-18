import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync,existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { privateComputeManager,privateGridStatus,HEARTBEAT_TTL_MS } from "../../lib/core/trusted-compute.mjs";
import { createHeartbeatLab,discoverLocalCapacity,reportToLab } from "../../lib/core/trusted-compute-lab.mjs";
import { Operations } from "../../lib/operations/store.mjs";
import { portfolioAgentGraph } from "../../lib/operations/agent-graph.mjs";

const env={NEXUS_TRUSTED_GRID_ENABLED:"1"},initial=Date.UTC(2026,11,17,19);
const report={version:1,cpuThreads:8,ram:{totalMiB:32768,freeMiB:16384},
  gpus:[{totalMiB:24576,freeMiB:22000}],models:["fixture:7b"]};
const requirement={model:"fixture:7b",minFreeGpuMiB:16000,minFreeRamMiB:8000};
function setup(environment="test"){
  const root=mkdtempSync(path.join(tmpdir(),"nexus-private-grid-"));
  let stopped=false,at=initial;
  const store={root,environment,globalStop:()=>stopped};
  const create=(override={})=>privateComputeManager(store,{env,clock:()=>at,...override});
  return {store,create,stop:()=>stopped=true,tick:n=>at+=n};
}
function enroll(m,r=report){const n=m.enroll({ownerConsent:true});m.heartbeat(n.token,r);return n;}
test("default off, production denied, explicit owner consent required",()=>{
  const f=setup(),m=f.create();
  assert.equal(f.create({env:{}}).status().enabled,false);
  assert.throws(()=>f.create({env:{}}).enroll({ownerConsent:true}),/disabled/);
  assert.throws(()=>setup("production").create().enroll({ownerConsent:true}),/disabled/);
  for(const r of [{},{ownerConsent:false},{ownerConsent:true,host:"not-supported"}])
    assert.throws(()=>m.enroll(r),/consent/);
  assert.equal(existsSync(path.join(f.store.root,"core-private-compute.sqlite")),false);
});
test("unique enrollment, hashed token at rest, durable capacity reports and redacted status",()=>{
  const f=setup();const a=enroll(f.create()),b=enroll(f.create());
  assert.notEqual(a.nodeId,b.nodeId);assert.notEqual(a.token,b.token);
  const db=new DatabaseSync(path.join(f.store.root,"core-private-compute.sqlite"),{readOnly:true});
  try{
    const hashes=db.prepare("SELECT token_hash FROM nodes").all();
    assert.ok(hashes.every(x=>/^[a-f0-9]{64}$/.test(x.token_hash)));
    assert.ok(hashes.every(x=>!a.token.includes(x.token_hash)&&!b.token.includes(x.token_hash)));
  }finally{db.close();}
  const m=f.create(),status=m.status();
  assert.equal(status.enrolled,2);assert.equal(status.recent,2);assert.equal(status.largestFreeGpuMiB,22000);
  assert.equal(status.modelReporting,2);assert.equal(status.additionalProviderCostUSD,0);
  assert.doesNotMatch(JSON.stringify(status),/fixture:7b|token|nodeId/);
  assert.equal(m.plan(requirement).eligibleNodes,2);
});
test("invalid credentials and malformed capacity never refresh a report",()=>{
  const f=setup(),m=f.create(),n=m.enroll({ownerConsent:true});
  assert.throws(()=>m.heartbeat(n.nodeId+"."+"f".repeat(64),report),/authorization denied/);
  for(const r of [{...report,hostname:"private"},{...report,gpus:[{totalMiB:8,freeMiB:9}]},
    {...report,models:["contains spaces"]},{...report,cpuThreads:0},{...report,models:["same","same"]}])
    assert.throws(()=>m.heartbeat(n.token,r));
  assert.equal(m.status().recent,0);assert.equal(m.plan(requirement).status,"unavailable");
});
test("revocation invalidates credentials immediately, including while stopped",()=>{
  const f=setup(),m=f.create(),n=enroll(m);
  f.stop();
  assert.throws(()=>m.heartbeat(n.token,report),/stopped/);
  assert.throws(()=>m.plan(requirement),/stopped/);
  assert.equal(m.revoke(n.nodeId).revoked,true);
  assert.equal(m.revoke(n.nodeId).revoked,false);
  assert.equal(m.status().enrolled,0);
});
test("revoked and stale workers are not eligible; new heartbeat restores freshness",()=>{
  const f=setup(),m=f.create(),n=enroll(m);
  assert.equal(m.plan(requirement).status,"candidate");
  f.tick(HEARTBEAT_TTL_MS);assert.equal(m.plan(requirement).status,"unavailable");
  m.heartbeat(n.token,report);assert.equal(m.plan(requirement).status,"candidate");
  m.revoke(n.nodeId);
  assert.throws(()=>m.heartbeat(n.token,report),/authorization denied/);
  assert.equal(m.plan(requirement).status,"unavailable");
});
test("placement requires exact model and individual GPU/RAM fit; no cross-device VRAM summing",()=>{
  const f=setup(),m=f.create();
  enroll(m,{...report,gpus:[{totalMiB:12000,freeMiB:10000},{totalMiB:12000,freeMiB:10000}]});
  enroll(m,{...report,gpus:[{totalMiB:12000,freeMiB:10000}]});
  assert.equal(m.plan(requirement).status,"unavailable");
  enroll(m,{...report,models:["another:7b"]});
  enroll(m,{...report,ram:{totalMiB:10000,freeMiB:2000}});
  assert.equal(m.plan(requirement).status,"unavailable");
  const fit=enroll(m),plan=m.plan(requirement);
  assert.equal(plan.candidate.nodeId,fit.nodeId);assert.equal(plan.eligibleNodes,1);
  assert.equal(plan.execution,false);
  assert.throws(()=>m.plan({...requirement,prompt:"unaccepted"}),/requirements/);
});
test("local capacity discovery only uses fixed read-only probes; no host identifiers",async()=>{
  const calls=[];
  const result=await discoverLocalCapacity({
    system:{totalmem:()=>32768*1048576,freemem:()=>16384*1048576,availableParallelism:()=>8},
    execute:async(command,args,options)=>{calls.push({command,args,options});return {stdout:"24576, 22000\nN/A, N/A\n"};},
    transport:async(url,init)=>{calls.push({url,init});return Response.json({models:[{name:"fixture:7b"},{name:"invalid model!"},{name:"fixture:7b"}]});},
  });
  assert.deepEqual(result,report);assert.equal(calls[0].command,"nvidia-smi");
  assert.equal(calls[1].url,"http://127.0.0.1:11434/api/tags");assert.equal(calls[1].init.redirect,"error");
  const absent=await discoverLocalCapacity({execute:async()=>{throw Error("absent");},transport:async()=>{throw Error("absent");}});
  assert.deepEqual(absent.gpus,[]);assert.deepEqual(absent.models,[]);
});
test("authenticated worker heartbeat through real loopback HTTP, unknown path and token denied",async t=>{
  const f=setup(),m=f.create(),n=m.enroll({ownerConsent:true}),lab=createHeartbeatLab(m);
  const port=await lab.listen();t.after(()=>lab.close());
  assert.equal(lab.address().address,"127.0.0.1");
  const ack=await reportToLab({port,token:n.token,report,confirmedOwnerConsent:true});
  assert.equal(ack.accepted,true);assert.equal(m.plan(requirement).status,"candidate");
  await assert.rejects(reportToLab({port,token:n.nodeId+"."+"b".repeat(64),report,confirmedOwnerConsent:true}),/rejected/);
  await assert.rejects(reportToLab({port,token:n.token,report,confirmedOwnerConsent:false}),/confirmation/);
  assert.equal((await fetch("http://127.0.0.1:"+port+"/v1/admin/enroll")).status,404);
  assert.equal((await fetch("http://127.0.0.1:"+port+"/v1/nodes/heartbeat",{method:"POST",body:"{}"})).status,401);
  m.revoke(n.nodeId);
  await assert.rejects(reportToLab({port,token:n.token,report,confirmedOwnerConsent:true}),/rejected/);
});
test("private grid remains one redacted portfolio node with two companies; graph creates no provider state",t=>{
  const prev=process.env.NEXUS_OPERATIONS_ENV,old=process.env.NEXUS_TRUSTED_GRID_ENABLED;
  process.env.NEXUS_OPERATIONS_ENV="test";process.env.NEXUS_TRUSTED_GRID_ENABLED="1";
  const s=new Operations(mkdtempSync(path.join(tmpdir(),"nexus-private-ops-")));
  t.after(()=>{s.close();for(const [k,v] of [["NEXUS_OPERATIONS_ENV",prev],["NEXUS_TRUSTED_GRID_ENABLED",old]])if(v===undefined)delete process.env[k];else process.env[k]=v;});
  assert.equal(privateGridStatus(s,initial).recent,0);
  assert.equal(existsSync(path.join(s.root,"core-private-compute.sqlite")),false);
  s.tx(()=>s.createTenant("fixture-other","Fixture Other","test"));
  const m=privateComputeManager(s,{clock:()=>initial}),n=enroll(m);
  const graph=portfolioAgentGraph(s,initial);
  assert.equal(graph.nodes.filter(x=>x.group==="company").length,2);
  assert.equal(graph.nodes.filter(x=>x.id==="core:trusted-compute").length,1);
  assert.equal(graph.nodes.find(x=>x.id==="core:trusted-compute").status,"registered");
  assert.ok(graph.edges.some(e=>e.source==="core:distributed-intelligence"&&e.target==="core:trusted-compute"));
  assert.ok(!JSON.stringify(graph).includes(n.token)&&!JSON.stringify(graph).includes(n.nodeId));
  s.db.prepare("UPDATE settings SET value='true' WHERE key='emergency'").run();
  assert.equal(portfolioAgentGraph(s,initial).nodes.find(x=>x.id==="core:trusted-compute").status,"paused");
});
