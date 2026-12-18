import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { privateComputeManager } from "../../lib/core/trusted-compute.mjs";
import { estimateGridCapacity } from "../../lib/core/grid-capacity-plan.mjs";

const empty={enabled:true,stateAvailable:true,recent:0,gpuReportingNodes:0,reportedGpuCount:0,totalReportedFreeGpuMiB:0,largestFreeGpuMiB:0};
test("published model metadata, byte units, headroom and illustrative counts",()=>{
  const pro=estimateGridCapacity("deepseek-v4-pro",empty),flash=estimateGridCapacity("deepseek-v4-flash",empty);
  assert.equal(pro.totalParameters,1600000000000);assert.equal(pro.rawFourBitBytes,800000000000);
  assert.equal(pro.officialRepositoryBytes,865000000000);assert.equal(pro.estimatedPlanningBytes,1200000000000);
  assert.equal(pro.activeParameters,49000000000);assert.equal(flash.totalParameters,284000000000);
  assert.equal(flash.officialRepositoryBytes,160000000000);assert.equal(flash.estimatedPlanningBytes,200000000000);
  assert.equal(pro.idealizedFullyFreeGpuCounts.find(x=>x.gpuGiB===24).count,47);
  assert.equal(flash.idealizedFullyFreeGpuCounts.find(x=>x.gpuGiB===24).count,8);
  assert.equal(pro.status,"no-recent-gpu-reports");assert.equal(pro.deployable,false);
});
test("aggregate above budget still cannot authorize sharding or execution",()=>{
  const report={...empty,recent:16,gpuReportingNodes:16,reportedGpuCount:64,totalReportedFreeGpuMiB:64*24*1024,largestFreeGpuMiB:24*1024};
  const r=estimateGridCapacity("deepseek-v4-pro",report);
  assert.equal(r.status,"arithmetic-capacity-only");assert.equal(r.aggregateDeficitMiB,0);
  assert.equal(r.deployable,false);assert.equal(r.execution,false);assert.ok(r.blockers.length>0);
  const invalid=estimateGridCapacity("deepseek-v4-pro",{...report,enabled:false});
  assert.equal(invalid.status,"inventory-unavailable-or-disabled");assert.equal(invalid.reportedAggregateFreeGpuMiB,0);
  assert.throws(()=>estimateGridCapacity("unknown",report),/Unrecognized/);
});
test("registry aggregates fresh enrolled reports without identities; revocation and expiry remove them",()=>{
  let at=Date.UTC(2026,11,18,12);
  const manager=privateComputeManager({root:mkdtempSync(path.join(tmpdir(),"nexus-capacity-test-")),environment:"test",globalStop:()=>false},
    {env:{NEXUS_TRUSTED_GRID_ENABLED:"1"},clock:()=>at});
  const report={version:1,cpuThreads:8,ram:{totalMiB:32768,freeMiB:16384},gpus:[{totalMiB:24576,freeMiB:20000}],models:["fixture:7b"]};
  const a=manager.enroll({ownerConsent:true}),b=manager.enroll({ownerConsent:true});
  manager.heartbeat(a.token,report);manager.heartbeat(b.token,report);
  const estimated=estimateGridCapacity("deepseek-v4-pro",manager.status());
  assert.equal(estimated.reportedAggregateFreeGpuMiB,40000);assert.equal(estimated.largestReportedFreeGpuMiB,20000);
  assert.equal(estimated.status,"below-arithmetic-planning-budget");
  assert.ok(!JSON.stringify(estimated).includes(a.nodeId)&&!JSON.stringify(estimated).includes(a.token));
  manager.revoke(a.nodeId);assert.equal(estimateGridCapacity("deepseek-v4-pro",manager.status()).reportedAggregateFreeGpuMiB,20000);
  at+=120000;assert.equal(estimateGridCapacity("deepseek-v4-pro",manager.status()).reportedAggregateFreeGpuMiB,0);
});
