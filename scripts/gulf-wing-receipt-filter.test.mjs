import assert from "node:assert/strict";
import test from "node:test";
import { filterGulfWingReceipts } from "../lib/gulf-wing-receipt-filter.ts";

const receipts = Object.freeze([
  Object.freeze({ eventId: "EVT_1", jobId: "JOB_A", eventType: "job.rework" }),
  Object.freeze({ eventId: "EVT_2", jobId: "JOB_A", eventType: "job.approved" }),
  Object.freeze({ eventId: "EVT_3", jobId: "JOB_B", eventType: "job.rework" }),
]);

test("receipt type and query intersect without obscuring historical rework", () => {
  assert.deepEqual(filterGulfWingReceipts(receipts, "  job_a ", "job.rework"), [receipts[0]]);
  assert.deepEqual(filterGulfWingReceipts(receipts, "job_a", "job.approved"), [receipts[1]]);
  assert.deepEqual(filterGulfWingReceipts(receipts, "evt_3", "job.rework"), [receipts[2]]);
  assert.deepEqual(filterGulfWingReceipts(receipts, "evt_3", "job.approved"), []);
});

test("clear restores all loaded receipts; filtering never sorts or mutates them", () => {
  assert.deepEqual(filterGulfWingReceipts(receipts, "", "job.rework"), [receipts[0], receipts[2]]);
  const unfiltered = filterGulfWingReceipts(receipts, "  ", "");
  assert.deepEqual(unfiltered, receipts);
  assert.notEqual(unfiltered, receipts);
  assert.deepEqual(filterGulfWingReceipts([], "job_a", "job.rework"), []);
});
