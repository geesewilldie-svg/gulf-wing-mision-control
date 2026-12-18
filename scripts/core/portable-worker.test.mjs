import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync,mkdirSync,existsSync,readFileSync,writeFileSync,unlinkSync,readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFile,execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { buildPortableWorkerBundle } from "./worker-bundle.mjs";
import { PORTABLE_FILES,verifyPortableBundle } from "../../lib/core/portable-integrity.mjs";
import { privateComputeManager } from "../../lib/core/trusted-compute.mjs";
import { createPrivateWorkerServer } from "../../lib/core/private-worker-transport.mjs";
import { inspectPinnedServerCertificate } from "../../lib/core/private-worker-client.mjs";
import { inspectCoordinatorReadiness } from "../../lib/core/private-worker-readiness.mjs";

const exec=promisify(execFile);
function bundle(){
  // Run extracted scripts under the project's authorized workspace; some
  // Windows managed sandboxes deny Node module realpath on temp ancestors.
  const fixtures=path.join(process.cwd(),".gulf-wing","portable-test-fixtures");
  mkdirSync(fixtures,{recursive:true});
  const parent=mkdtempSync(path.join(fixtures,"bundle-")),root=path.join(parent,"package");
  buildPortableWorkerBundle(root);return {root,parent};
}
const run=(root,args,extra={})=>exec(process.execPath,["scripts/core/portable-worker.mjs",...args],{
  cwd:root,timeout:25000,maxBuffer:32768,windowsHide:true,env:{...process.env,...extra},
});
function certificate(t,parent){
  const keyFile=path.join(parent,"key.pem"),certFile=path.join(parent,"cert.pem");
  const gitOpenSSL="C:\\Program Files\\Git\\usr\\bin\\openssl.exe";
  const openssl=process.env.NEXUS_TEST_OPENSSL||(process.platform==="win32"&&existsSync(gitOpenSSL)?gitOpenSSL:"openssl");
  t.after(()=>{for(const file of [keyFile,certFile])if(existsSync(file))unlinkSync(file);});
  execFileSync(openssl,["req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN=127.0.0.1",
    "-addext","subjectAltName=IP:127.0.0.1","-keyout",keyFile,"-out",certFile],{stdio:"ignore",timeout:10000,windowsHide:true});
  return {key:readFileSync(keyFile),cert:readFileSync(certFile),certFile};
}
function listFiles(root,rel=""){
  return readdirSync(path.join(root,rel),{withFileTypes:true}).flatMap(e=>{
    const p=rel?rel+"/"+e.name:e.name;return e.isDirectory()?listFiles(root,p):[p];
  });
}
test("standalone package contains exact worker-only allowlist, verifies and refuses modification or overwrite",async()=>{
  const {root}=bundle();
  assert.deepEqual(listFiles(root).sort(),[...PORTABLE_FILES,"manifest.json"].sort());
  assert.equal(verifyPortableBundle(root).verified,true);
  assert.throws(()=>buildPortableWorkerBundle(root));
  const check=await run(root,["verify"]);assert.equal(JSON.parse(check.stdout).verified,true);
  assert.ok(!existsSync(path.join(root,"lib/core/trusted-compute.mjs")));
  assert.ok(!existsSync(path.join(root,"lib/core/private-worker-transport.mjs")));
  writeFileSync(path.join(root,"README.md"),"altered package");
  assert.throws(()=>verifyPortableBundle(root),/integrity/);
  await assert.rejects(run(root,["verify"]));
});
test("packaged doctor executes from clean directory, no connection or job; explicit confirmation required",async()=>{
  const {root}=bundle();
  await assert.rejects(run(root,["doctor"]));
  const r=JSON.parse((await run(root,["doctor","--confirm-local-check"])).stdout);
  assert.ok(r.nodeMajor>=24);assert.equal(r.networkEnrollmentVerified,false);assert.equal(r.additionalProviderCostUSD,0);
  assert.ok(!Object.hasOwn(r,"localOwnerOnlyEligibleModelLabels"));
  assert.ok(!JSON.stringify(r).includes("NEXUS_PRIVATE_NODE_TOKEN"));
});
test("portable certificate check verifies IP, expiry and separate fingerprint offline",async t=>{
  const {root,parent}=bundle(),keys=certificate(t,parent);
  const r=JSON.parse((await run(root,["cert-check","127.0.0.1",keys.certFile])).stdout);
  assert.equal(r.connected,false);assert.equal(r.ipMatches,true);
  assert.match(r.fingerprint256,/^([A-F0-9]{2}:){31}[A-F0-9]{2}$/);
  assert.throws(()=>inspectPinnedServerCertificate("10.0.0.1",keys.cert),/IP/);
  assert.throws(()=>inspectPinnedServerCertificate("127.0.0.1",keys.cert,{now:Date.UTC(2050,0,1)}),/validity/);
  assert.throws(()=>inspectPinnedServerCertificate("127.0.0.1",keys.cert,{expectedFingerprint:"00:".repeat(31)+"00"}),/fingerprint/);
  await assert.rejects(run(root,["cert-check","8.8.8.8",keys.certFile]));
});
test("coordinator offline readiness verifies interface and certificate/key pair without starting listener",t=>{
  const {parent}=bundle(),keys=certificate(t,parent);
  const otherParent=mkdtempSync(path.join(path.dirname(parent),"cert-")),wrong=certificate(t,otherParent);
  const opts={host:"127.0.0.1",cert:keys.cert,key:keys.key,status:{enabled:true,stateAvailable:true,syntheticJobsEnabled:true},
    confirmedLocalCheck:true,interfaces:()=>({})};
  const r=inspectCoordinatorReadiness(opts);
  assert.equal(r.readyForExplicitBind,true);assert.equal(r.listenerStarted,false);assert.equal(r.remoteConnectivityVerified,false);
  assert.equal(r.readyForAttemptedPrivateDeviceConnection,false);
  assert.equal(inspectCoordinatorReadiness({...opts,key:wrong.key}).keyMatches,false);
  assert.equal(inspectCoordinatorReadiness({...opts,host:"10.0.0.1"}).readyForExplicitBind,false);
  assert.equal(inspectCoordinatorReadiness({...opts,status:{enabled:false}}).readyForExplicitBind,false);
  assert.throws(()=>inspectCoordinatorReadiness({...opts,confirmedLocalCheck:false}),/Explicit/);
});
test("clean portable package performs actual pinned TLS heartbeat and ordered CPU pipeline, no model load",async t=>{
  const {root,parent}=bundle(),keys=certificate(t,parent),flags={NEXUS_OPERATIONS_ENV:"test",NEXUS_TRUSTED_GRID_ENABLED:"1",
    NEXUS_PRIVATE_JOBS_ENABLED:"1",NEXUS_PRIVATE_PIPELINE_ENABLED:"1"};
  const store={root:mkdtempSync(path.join(tmpdir(),"nexus-portable-coordinator-")),environment:"test",globalStop:()=>false};
  const manager=privateComputeManager(store,{env:flags}),a=manager.enroll({ownerConsent:true}),b=manager.enroll({ownerConsent:true});
  const server=createPrivateWorkerServer(manager,keys);t.after(()=>{manager.revoke(a.nodeId);manager.revoke(b.nodeId);return server.close();});
  const port=String(await server.listen()),fingerprint=inspectPinnedServerCertificate("127.0.0.1",keys.cert).fingerprint256;
  const envFor=token=>({...flags,NEXUS_GRID_CERT_FILE:keys.certFile,NEXUS_GRID_EXPECTED_FINGERPRINT:fingerprint,NEXUS_PRIVATE_NODE_TOKEN:token});
  const heartbeat=["heartbeat","127.0.0.1",port,"--confirm-owner-consent"];
  await assert.rejects(run(root,heartbeat,{...envFor(a.token),NEXUS_GRID_EXPECTED_FINGERPRINT:"00:".repeat(31)+"00"}));
  await assert.rejects(run(root,heartbeat,{...envFor(a.token),NEXUS_GRID_EXPECTED_FINGERPRINT:""}));
  assert.equal(manager.status().recent,0);
  const check=JSON.parse((await run(root,heartbeat,envFor(a.token))).stdout);
  assert.equal(check.accepted,true);assert.equal(check.jobClaimed,false);assert.ok(check.roundTripMs>=0);
  assert.equal(manager.status().recent,1);
  const doctor=JSON.parse((await run(root,["doctor","--confirm-local-check"])).stdout);
  if(!doctor.toyCpuCandidate){t.diagnostic("Actual host below 512 MiB CPU toy RAM floor; real pipeline not started");return;}
  manager.queueToyPipeline({confirmedToyPipeline:true});
  const stage=(s,token)=>run(root,["pipeline-once","127.0.0.1",port,s,"--confirm-owner-consent"],envFor(token));
  const aResult=JSON.parse((await stage("A",a.token)).stdout);
  if(aResult.status==="refused"||aResult.status==="no-job"){t.diagnostic("Actual host memory changed, stage A safely not executed");return;}
  assert.equal(aResult.status,"b-ready");
  const bResult=JSON.parse((await stage("B",b.token)).stdout);
  if(bResult.status==="refused"||bResult.status==="no-job"){t.diagnostic("Actual host memory changed, stage B safely not executed");return;}
  assert.equal(bResult.status,"pass");assert.equal(manager.status().pipelines.passed,1);
  t.diagnostic("Real packaged worker CPU stages A and B completed on one development host; no GPU/model generation");
  manager.revoke(a.nodeId);manager.revoke(b.nodeId);assert.equal(manager.status().recent,0);
});
