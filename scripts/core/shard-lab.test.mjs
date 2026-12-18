import test from "node:test";
import assert from "node:assert/strict";
import { runFixedShardLab } from "./shard-lab.mjs";
test("one actual fixed two-layer neural forward pass across separate local CPU processes",async()=>{
  await assert.rejects(runFixedShardLab(),/confirmation/);
  const result=await runFixedShardLab({confirmedLocalTest:true});
  assert.deepEqual(result.activation,[4,3,0]);assert.deepEqual(result.output,[6,4]);
  assert.equal(result.distinctProcesses,true);assert.equal(result.passed,true);
  assert.equal(result.actualLlm,false);assert.equal(result.physicalHosts,1);
});
