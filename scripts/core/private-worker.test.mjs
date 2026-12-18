import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync,readFileSync,existsSync,unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync,execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { privateComputeManager,PRIVATE_CASE,PRIVATE_LEASE_MS,TOY_PIPELINE_CASE,TOY_PIPELINE_LEASE_MS,TOY_PIPELINE_RAM_FLOOR } from "../../lib/core/trusted-compute.mjs";
import { createPrivateWorkerServer,createPrivateWorkerClient,isPrivateGridAddress,runPrivateWorkerOnce,executeFixedSynthetic,executeToyPipelineStage } from "../../lib/core/private-worker-transport.mjs";

const env={NEXUS_TRUSTED_GRID_ENABLED:"1",NEXUS_PRIVATE_JOBS_ENABLED:"1"};
const report={version:1,cpuThreads:8,ram:{totalMiB:16384,freeMiB:8192},gpus:[{totalMiB:8192,freeMiB:6000}],models:["fixture:7b"]};
const queue={confirmedSynthetic:true,model:"fixture:7b",minFreeGpuMiB:4096,minFreeRamMiB:4096};
const claim={approvedModel:"fixture:7b"};
function fixture(environment="test",override=env){
  let at=Date.UTC(2026,11,18,12),stop=false;
  const store={root:mkdtempSync(path.join(tmpdir(),"nexus-worker-test-")),environment,globalStop:()=>stop};
  const manager=privateComputeManager(store,{env:override,clock:()=>at});
  return {manager,store,advance:ms=>at+=ms,stop:()=>stop=true};
}
function enroll(m,r=report){const n=m.enroll({ownerConsent:true});m.heartbeat(n.token,r);return n;}
function certificate(t){
  const root=mkdtempSync(path.join(tmpdir(),"nexus-test-tls-")),keyFile=path.join(root,"key.pem"),certFile=path.join(root,"cert.pem");
  const gitOpenSSL="C:\\Program Files\\Git\\usr\\bin\\openssl.exe";
  const openssl=process.env.NEXUS_TEST_OPENSSL||(process.platform==="win32"&&existsSync(gitOpenSSL)?gitOpenSSL:"openssl");
  t.after(()=>{for(const file of [keyFile,certFile])if(existsSync(file))unlinkSync(file);});
  execFileSync(openssl,["req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN=127.0.0.1",
    "-addext","subjectAltName=IP:127.0.0.1","-keyout",keyFile,"-out",certFile],{stdio:"ignore",timeout:10000,windowsHide:true});
  return {key:readFileSync(keyFile),cert:readFileSync(certFile)};
}
test("separate synthetic opt-in, explicit fixed task, RAM floor and three-per-day budget",()=>{
  const disabled=fixture("test",{NEXUS_TRUSTED_GRID_ENABLED:"1"}).manager;
  assert.throws(()=>disabled.queueSynthetic(queue),/disabled/);
  assert.throws(()=>fixture("production").manager.queueSynthetic(queue),/disabled/);
  const f=fixture(),m=f.manager;
  for(const bad of [{...queue,prompt:"arbitrary"},{...queue,confirmedSynthetic:false},{...queue,minFreeRamMiB:1024}])
    assert.throws(()=>m.queueSynthetic(bad),/fixed synthetic/);
  for(let i=0;i<3;i++)assert.equal(m.queueSynthetic(queue).state,"queued");
  assert.throws(()=>m.queueSynthetic(queue),/Daily/);
  f.advance(86400000);assert.equal(m.queueSynthetic(queue).state,"queued");
});
test("lease assigned once only to eligible model/capacity, bound to worker and one-time result",()=>{
  const f=fixture(),m=f.manager,a=enroll(m),b=enroll(m),low=enroll(m,{...report,ram:{totalMiB:8192,freeMiB:2048}});
  const job=m.queueSynthetic(queue);
  assert.equal(m.claimSynthetic(low.token,claim).job,null);
  assert.equal(m.claimSynthetic(a.token,{approvedModel:"other:7b"}).job,null);
  const leased=m.claimSynthetic(a.token,claim).job;
  assert.equal(leased.jobId,job.jobId);assert.equal(leased.caseId,PRIVATE_CASE);
  assert.equal(m.claimSynthetic(b.token,claim).job,null);
  assert.throws(()=>m.finishSynthetic(b.token,{jobId:job.jobId,outcome:"pass"}),/lease/);
  assert.throws(()=>m.finishSynthetic(a.token,{jobId:job.jobId,outcome:"pass",text:"private"}),/Invalid/);
  assert.equal(m.finishSynthetic(a.token,{jobId:job.jobId,outcome:"pass"}).accepted,true);
  assert.throws(()=>m.finishSynthetic(a.token,{jobId:job.jobId,outcome:"pass"}),/lease/);
  assert.equal(m.status().jobs.passed,1);
  assert.ok(!JSON.stringify(m.status()).includes(a.nodeId));
});
test("stale report, expired lease, revocation, and emergency stop prevent completion",()=>{
  const f=fixture(),m=f.manager,a=enroll(m),first=m.queueSynthetic(queue);
  assert.equal(m.claimSynthetic(a.token,claim).job.jobId,first.jobId);
  f.advance(PRIVATE_LEASE_MS);
  assert.throws(()=>m.finishSynthetic(a.token,{jobId:first.jobId,outcome:"pass"}),/lease/);
  const second=m.queueSynthetic(queue);
  f.advance(120000);
  assert.equal(m.claimSynthetic(a.token,claim).job,null);
  m.heartbeat(a.token,report);assert.equal(m.claimSynthetic(a.token,claim).job,null);
  assert.notEqual(second.jobId,first.jobId);
  const third=m.queueSynthetic(queue);assert.equal(m.claimSynthetic(a.token,claim).job.jobId,third.jobId);
  m.revoke(a.nodeId);assert.throws(()=>m.finishSynthetic(a.token,{jobId:third.jobId,outcome:"pass"}),/authorization/);
  assert.equal(m.status().jobs.leased,0);
  f.stop();assert.throws(()=>m.claimSynthetic(a.token,claim),/disabled/);
});
test("private IPv4 scope, no wildcard, public or arbitrary host",()=>{
  for(const a of ["127.0.0.1","10.0.0.1","172.16.1.2","192.168.0.1","100.64.1.2"])assert.ok(isPrivateGridAddress(a));
  for(const a of ["0.0.0.0","8.8.8.8","172.32.0.1","100.128.0.1","localhost","::1","127.0.0.2","10.1.1.999"])assert.equal(isPrivateGridAddress(a),false);
});
test("worker refuses unexpected case, arbitrary prompt, wrong model, insufficient resources, unloaded model",async()=>{
  const lease={jobId:"00000000-0000-0000-0000-000000000000",caseId:PRIVATE_CASE,model:"fixture:7b",minFreeGpuMiB:4096,minFreeRamMiB:4096,leaseMs:PRIVATE_LEASE_MS};
  let calls=0;const options={approvedModel:"fixture:7b",discover:async()=>report,transport:async()=>{calls++;return Response.json({models:[]});}};
  for(const bad of [{...lease,caseId:"custom"},{...lease,prompt:"arbitrary"},{...lease,model:"other"},{...lease,minFreeRamMiB:1024}])
    assert.equal(await executeFixedSynthetic(bad,options),"refused");
  assert.equal(calls,0);
  assert.equal(await executeFixedSynthetic(lease,{...options,discover:async()=>({...report,ram:{totalMiB:16384,freeMiB:1000}})}),"refused");
  assert.equal(calls,0);
  assert.equal(await executeFixedSynthetic(lease,options),"refused");assert.equal(calls,1);
});
test("actual HTTPS job round trip, mismatched certificate rejected, fixed local inference adapter simulated",async t=>{
  const f=fixture(),m=f.manager,node=m.enroll({ownerConsent:true}),keys=certificate(t),wrong=certificate(t);
  const server=createPrivateWorkerServer(m,keys);t.after(()=>server.close());
  await assert.rejects(server.listen({host:"0.0.0.0"}),/private-interface/);
  await assert.rejects(server.listen({host:"192.168.1.1"}),/private-interface/);
  const port=await server.listen();
  assert.equal(server.address().address,"127.0.0.1");
  const options={host:"127.0.0.1",port,token:node.token,confirmedOwnerConsent:true};
  const bad=createPrivateWorkerClient({...options,cert:wrong.cert});
  await assert.rejects(bad.heartbeat(report),/encrypted connection failed/);
  assert.equal(m.status().recent,0);
  const client=createPrivateWorkerClient({...options,cert:keys.cert});
  m.queueSynthetic(queue);
  const calls=[];
  const result=await runPrivateWorkerOnce({client,confirmedOwnerConsent:true,approvedModel:"fixture:7b",discover:async()=>report,
    transport:async(url,init)=>{
      calls.push({url,init});
      return url.endsWith("/api/ps")?Response.json({models:[{name:"fixture:7b"}]}):Response.json({done:true,response:"56"});
    }});
  assert.equal(result.status,"pass");assert.equal(m.status().jobs.passed,1);assert.equal(calls.length,2);
  assert.equal(calls[0].url,"http://127.0.0.1:11434/api/ps");
  assert.equal(calls[1].url,"http://127.0.0.1:11434/api/generate");
  const body=JSON.parse(calls[1].init.body);
  assert.equal(body.model,"fixture:7b");assert.equal(body.prompt,"What is 7 multiplied by 8? Return only the integer answer.");
  assert.equal(body.options.num_predict,16);assert.equal(body.stream,false);
  assert.equal((await client.claim("fixture:7b")).job,null);
  m.revoke(node.nodeId);await assert.rejects(client.heartbeat(report),/response rejected/);
});
test("two independent worker processes concurrently claim separate jobs over real TLS with simulated local inference",async t=>{
  const f=fixture(),m=f.manager,a=m.enroll({ownerConsent:true}),b=m.enroll({ownerConsent:true}),keys=certificate(t);
  const server=createPrivateWorkerServer(m,keys);t.after(()=>server.close());
  const port=await server.listen();
  m.queueSynthetic(queue);m.queueSynthetic(queue);
  const cwd=fileURLToPath(new URL("../../",import.meta.url));
  const workerCode=`
    import {createPrivateWorkerClient,runPrivateWorkerOnce} from "./lib/core/private-worker-transport.mjs";
    const client=createPrivateWorkerClient({host:"127.0.0.1",port:Number(process.env.NEXUS_TEST_PORT),
      cert:process.env.NEXUS_TEST_CERT_PEM,token:process.env.NEXUS_TEST_WORKER_TOKEN,confirmedOwnerConsent:true});
    const report=JSON.parse(process.env.NEXUS_TEST_REPORT);
    const result=await runPrivateWorkerOnce({client,approvedModel:"fixture:7b",confirmedOwnerConsent:true,
      discover:async()=>report,transport:async url=>url.endsWith("/api/ps")?
        Response.json({models:[{name:"fixture:7b"}]}):Response.json({done:true,response:"56"})});
    console.log(JSON.stringify(result));
  `;
  const run=token=>promisify(execFile)(process.execPath,["--input-type=module","-e",workerCode],{
    cwd,timeout:20000,maxBuffer:8192,windowsHide:true,env:{...process.env,NEXUS_TEST_PORT:String(port),
      NEXUS_TEST_CERT_PEM:keys.cert.toString("utf8"),NEXUS_TEST_WORKER_TOKEN:token,NEXUS_TEST_REPORT:JSON.stringify(report)},
  });
  const results=await Promise.all([run(a.token),run(b.token)]);
  assert.deepEqual(results.map(r=>JSON.parse(r.stdout).status),["pass","pass"]);
  const status=m.status();assert.equal(status.recent,2);assert.equal(status.jobs.passed,2);
  assert.equal(status.jobs.queued,0);assert.equal(status.jobs.leased,0);
  assert.equal(status.gpuReportingNodes,2);assert.equal(status.reportedGpuCount,2);
  assert.equal(status.totalReportedFreeGpuMiB,12000);assert.equal(status.largestFreeGpuMiB,6000);
  m.revoke(a.nodeId);m.revoke(b.nodeId);assert.equal(m.status().gpuReportingNodes,0);
});
const pipelineEnv={...env,NEXUS_PRIVATE_PIPELINE_ENABLED:"1"};
const cpuReport={...report,gpus:[],models:[]};
const confirmPipeline={confirmedToyPipeline:true};
test("toy pipeline requires separate opt-in, fixed payload, one daily run, and distinct stage credentials",()=>{
  assert.throws(()=>fixture().manager.queueToyPipeline(confirmPipeline),/disabled/);
  const f=fixture("test",pipelineEnv),m=f.manager;
  assert.throws(()=>m.queueToyPipeline({...confirmPipeline,input:[1,2,3]}),/confirmation/);
  const a=enroll(m,cpuReport),b=enroll(m,cpuReport),p=m.queueToyPipeline(confirmPipeline);
  assert.throws(()=>m.queueToyPipeline(confirmPipeline),/Daily/);
  assert.equal(m.claimToyStage(b.token,{approvedStage:"B"}).job,null);
  const first=m.claimToyStage(a.token,{approvedStage:"A"}).job;
  assert.deepEqual(first.input,[2,-1,3]);assert.equal(first.pipelineId,p.pipelineId);
  assert.equal(m.claimToyStage(b.token,{approvedStage:"A"}).job,null);
  assert.throws(()=>m.finishToyStage(b.token,{pipelineId:p.pipelineId,stage:"A",outcome:"completed",values:[4,3,0]}),/lease/);
  assert.equal(m.finishToyStage(a.token,{pipelineId:p.pipelineId,stage:"A",outcome:"completed",values:[4,3,0]}).state,"b-ready");
  assert.equal(m.claimToyStage(a.token,{approvedStage:"B"}).job,null);
  const second=m.claimToyStage(b.token,{approvedStage:"B"}).job;
  assert.deepEqual(second.input,[4,3,0]);assert.equal(second.pipelineId,p.pipelineId);
  assert.equal(m.finishToyStage(b.token,{pipelineId:p.pipelineId,stage:"B",outcome:"completed",values:[6,4]}).state,"pass");
  assert.throws(()=>m.finishToyStage(b.token,{pipelineId:p.pipelineId,stage:"B",outcome:"completed",values:[6,4]}),/lease/);
  assert.equal(m.status().pipelines.passed,1);assert.equal(m.status().reportedGpuCount,0);
});
test("incorrect activation, expired stage, revoked first worker, insufficient memory and emergency stop fail closed",()=>{
  const make=()=>{const f=fixture("test",pipelineEnv),m=f.manager,a=enroll(m,cpuReport),b=enroll(m,cpuReport);return {...f,a,b,p:m.queueToyPipeline(confirmPipeline)};};
  const wrong=make();wrong.manager.claimToyStage(wrong.a.token,{approvedStage:"A"});
  assert.equal(wrong.manager.finishToyStage(wrong.a.token,{pipelineId:wrong.p.pipelineId,stage:"A",outcome:"completed",values:[1,2,3]}).state,"fail");
  assert.equal(wrong.manager.claimToyStage(wrong.b.token,{approvedStage:"B"}).job,null);
  const stale=make();stale.manager.claimToyStage(stale.a.token,{approvedStage:"A"});stale.advance(TOY_PIPELINE_LEASE_MS);
  assert.throws(()=>stale.manager.finishToyStage(stale.a.token,{pipelineId:stale.p.pipelineId,stage:"A",outcome:"completed",values:[4,3,0]}),/lease/);
  assert.equal(stale.manager.claimToyStage(stale.b.token,{approvedStage:"A"}).job,null);
  const revoked=make();revoked.manager.claimToyStage(revoked.a.token,{approvedStage:"A"});
  revoked.manager.finishToyStage(revoked.a.token,{pipelineId:revoked.p.pipelineId,stage:"A",outcome:"completed",values:[4,3,0]});
  revoked.manager.revoke(revoked.a.nodeId);assert.equal(revoked.manager.claimToyStage(revoked.b.token,{approvedStage:"B"}).job,null);
  const memory=make();memory.manager.heartbeat(memory.a.token,{...cpuReport,ram:{totalMiB:1024,freeMiB:511}});
  assert.equal(memory.manager.claimToyStage(memory.a.token,{approvedStage:"A"}).job,null);
  memory.stop();assert.throws(()=>memory.manager.claimToyStage(memory.b.token,{approvedStage:"A"}),/disabled/);
});
test("toy and independent inference leases cannot overlap on the same enrolled node",()=>{
  const f=fixture("test",pipelineEnv),m=f.manager,a=enroll(m),b=enroll(m);
  m.queueToyPipeline(confirmPipeline);m.queueSynthetic(queue);
  assert.ok(m.claimToyStage(a.token,{approvedStage:"A"}).job);
  assert.equal(m.claimSynthetic(a.token,claim).job,null);
  assert.ok(m.claimSynthetic(b.token,claim).job);
});
test("worker refuses wrong payload or low RAM and computes only approved toy partition",async()=>{
  const job={pipelineId:"00000000-0000-0000-0000-000000000000",caseId:TOY_PIPELINE_CASE,stage:"A",input:[2,-1,3],
    minFreeRamMiB:TOY_PIPELINE_RAM_FLOOR,leaseMs:TOY_PIPELINE_LEASE_MS};
  const opt={approvedStage:"A",discover:async()=>cpuReport};
  assert.deepEqual(await executeToyPipelineStage(job,opt),{outcome:"completed",values:[4,3,0]});
  assert.deepEqual(await executeToyPipelineStage({...job,input:[1,2,3]},opt),{outcome:"refused",values:null});
  assert.deepEqual(await executeToyPipelineStage({...job,command:"anything"},opt),{outcome:"refused",values:null});
  assert.deepEqual(await executeToyPipelineStage(job,{...opt,discover:async()=>({...cpuReport,ram:{totalMiB:1024,freeMiB:100}})}),{outcome:"refused",values:null});
  assert.deepEqual(await executeToyPipelineStage({...job,stage:"B",input:[4,3,0]},{...opt,approvedStage:"B"}),{outcome:"completed",values:[6,4]});
});
test("one actual two-layer forward pass across two distinct worker processes using real TLS",async t=>{
  const f=fixture("test",pipelineEnv),m=f.manager,a=m.enroll({ownerConsent:true}),b=m.enroll({ownerConsent:true}),keys=certificate(t);
  const server=createPrivateWorkerServer(m,keys);t.after(()=>server.close());const port=await server.listen();
  m.queueToyPipeline(confirmPipeline);
  const cwd=fileURLToPath(new URL("../../",import.meta.url));
  const workerCode=`
    import {createPrivateWorkerClient,runToyPipelineWorkerOnce} from "./lib/core/private-worker-transport.mjs";
    const client=createPrivateWorkerClient({host:"127.0.0.1",port:Number(process.env.NEXUS_TEST_PORT),
      cert:process.env.NEXUS_TEST_CERT_PEM,token:process.env.NEXUS_TEST_WORKER_TOKEN,confirmedOwnerConsent:true});
    const report=JSON.parse(process.env.NEXUS_TEST_REPORT);
    const result=await runToyPipelineWorkerOnce({client,approvedStage:process.env.NEXUS_TEST_STAGE,confirmedOwnerConsent:true,discover:async()=>report});
    console.log(JSON.stringify(result));
  `;
  const run=async(token,stage)=>{
    const r=await promisify(execFile)(process.execPath,["--input-type=module","-e",workerCode],{
      cwd,timeout:20000,maxBuffer:8192,windowsHide:true,env:{...process.env,NEXUS_TEST_PORT:String(port),
        NEXUS_TEST_CERT_PEM:keys.cert.toString("utf8"),NEXUS_TEST_WORKER_TOKEN:token,NEXUS_TEST_REPORT:JSON.stringify(cpuReport),NEXUS_TEST_STAGE:stage},
    });return JSON.parse(r.stdout);
  };
  assert.equal((await run(b.token,"B")).status,"no-job");
  assert.equal((await run(a.token,"A")).status,"b-ready");
  assert.equal((await run(a.token,"B")).status,"no-job");
  assert.equal((await run(b.token,"B")).status,"pass");
  assert.equal(m.status().pipelines.passed,1);assert.equal(m.status().pipelines.leased,0);
  m.revoke(a.nodeId);m.revoke(b.nodeId);assert.equal(m.status().recent,0);
});
