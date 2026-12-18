import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Operations } from "../../lib/operations/store.mjs";
import { validateQuantumProposal,parseQuantumProposal } from "../../lib/operations/quantum-proposal.mjs";
import { quantumProposalContext,saveQuantumProposal } from "../../lib/operations/quantum-operations.mjs";

const tenant="gulf-wing-cohosting",actor="fixture-controller";
process.env.NEXUS_OPERATIONS_ENV="test";
const body=(measure="quality")=>({op:"quantum.propose",tenant,objective:"crew-scheduling",
  goal:"Compare two existing workflows",scoreMeasure:measure,resourceUnit:"crew-hours",target:70,resourceLimit:4,riskAversion:0.4});
const response=()=>({candidates:[
  {key:"stable",summary:"Use existing crew and checklist",costUsd:0,resources:2,scenarios:[{probability:0.5,score:72},{probability:0.5,score:84}]},
  {key:"volatile",summary:"Use a different assignment order",costUsd:0,resources:3,scenarios:[{probability:0.5,score:40},{probability:0.5,score:100}]},
  {key:"paid",summary:"A hypothetical paid tool",costUsd:1,resources:1,scenarios:[{probability:1,score:100}]}
]});
const identity={requestedModel:"fixture-local",reportedModel:"fixture-local"};
function setup(t){const s=new Operations(mkdtempSync(path.join(tmpdir(),"nexus-quantum-proposal-")));t.after(()=>s.close());return s;}
function proposal(s,measure="quality",company=tenant){
  const request=validateQuantumProposal(body(measure)),draft=parseQuantumProposal(JSON.stringify(response()),request);
  return s.tx(()=>saveQuantumProposal(s,company,quantumProposalContext(s,company),request,draft,identity,actor));
}
test("strict local AI draft schema, bounded notes and valid probabilities; no execution fields",()=>{
  const request=validateQuantumProposal(body());
  const draft=parseQuantumProposal(JSON.stringify(response()),request);
  assert.equal(draft.input.candidates.length,3);assert.equal(draft.notes[0].key,"stable");
  assert.deepEqual(parseQuantumProposal("\x60\x60\x60json\n"+JSON.stringify(response())+"\n\x60\x60\x60",request),draft);
  for(const bad of [
    {...body(),provider:"openai"},{...body(),goal:"x".repeat(601)},{...body(),target:-1},{...body(),scoreMeasure:" "},
    {...body(),resourceLimit:"4"}
  ])assert.throws(()=>validateQuantumProposal(bad));
  for(const change of [
    r=>r.execute=true,r=>r.candidates[0].command="launch",r=>r.candidates[0].summary="x".repeat(181),
    r=>r.candidates[0].scenarios[0].probability=0.2,r=>r.candidates[0].key=r.candidates[1].key,
    r=>r.candidates[0].costUsd="0",r=>r.candidates=[r.candidates[0]],
    r=>r.candidates[0].scenarios=Array(4).fill({probability:0.25,score:80})
  ]){const r=response();change(r);assert.throws(()=>parseQuantumProposal(JSON.stringify(r),request));}
  assert.throws(()=>parseQuantumProposal("I decided on a strategy.",request));
  assert.throws(()=>parseQuantumProposal("x".repeat(12001),request));
});
test("proposal stays unreviewed until a separate controller decision; provenance and edits are recorded",t=>{
  const s=setup(t),originalJobs=s.db.prepare("SELECT count(*) AS n FROM jobs").get().n;
  const p=proposal(s);
  let v=s.snapshot(tenant).quantumIntelligence;
  assert.equal(v.proposalCount,1);assert.equal(v.runCount,0);assert.equal(v.recentProposals[0].id,p.id);
  const command={op:"quantum.evaluate",input:p.input,proposalId:p.id,operatorReviewed:true};
  assert.throws(()=>s.command(tenant,{...command,operatorReviewed:false},actor),/review/i);
  assert.throws(()=>s.command(tenant,{...command,input:{...p.input,objective:"mismatch"}},actor),/objective/);
  s.tx(()=>s.createTenant("other-company","Other Company",actor));
  assert.throws(()=>s.command("other-company",command,actor),/not found/);
  assert.equal(s.snapshot("other-company").quantumIntelligence.proposalCount,0);
  command.input={...p.input,riskAversion:0.8};
  v=s.command(tenant,command,actor).quantumIntelligence;
  const run=v.recentRuns[0];
  assert.equal(run.source,"local-ai-reviewed");
  assert.equal(run.provenance.proposalId,p.id);
  assert.equal(run.provenance.model.requestedModel,"fixture-local");
  assert.equal(run.provenance.inputEdited,true);
  assert.equal(run.provenance.operatorReviewed,true);
  assert.equal(run.candidates[2].blockedReason,"additional-spend-blocked");
  assert.deepEqual(v.recentProposals,[]);
  assert.throws(()=>s.command(tenant,command,actor),/already reviewed/);
  assert.equal(s.db.prepare("SELECT count(*) AS n FROM jobs").get().n,originalJobs);
});
test("expiry, budget, permissions and emergency stop revision prevent stale draft saves",t=>{
  const s=setup(t),request=validateQuantumProposal(body()),draft=parseQuantumProposal(JSON.stringify(response()),request);
  const context=quantumProposalContext(s,tenant);
  s.command(tenant,{op:"pause",global:true,paused:true},actor);
  assert.throws(()=>quantumProposalContext(s,tenant),/paused/);
  s.command(tenant,{op:"pause",global:true,paused:false},actor);
  assert.throws(()=>s.tx(()=>saveQuantumProposal(s,tenant,context,request,draft,identity,actor)),/changed/);
  const p=proposal(s);
  s.tx(()=>s.put(tenant,"quantum-proposal",p.id,{...p,at:new Date(Date.now()-25*60*60*1000).toISOString()}));
  assert.throws(()=>s.command(tenant,{op:"quantum.evaluate",input:p.input,proposalId:p.id,operatorReviewed:true},actor),/expired/);
  const before=quantumProposalContext(s,tenant);
  s.command(tenant,{op:"pause",paused:true},actor);s.command(tenant,{op:"pause",paused:false},actor);
  assert.throws(()=>s.tx(()=>saveQuantumProposal(s,tenant,before,request,draft,identity,actor)),/changed/);
  s.tx(()=>s.put(tenant,"tenant","profile",{...s.tenant(tenant),allowedActions:["summary"]}));
  assert.throws(()=>quantumProposalContext(s,tenant),/research permission/);
});
test("AI-reviewed outcome calibration matches measure; manual and incompatible measures stay separate",t=>{
  const s=setup(t);
  const evaluate=(p)=>s.command(tenant,{op:"quantum.evaluate",input:p.input,proposalId:p.id,operatorReviewed:true},actor).quantumIntelligence.recentRuns.find(r=>r.provenance?.proposalId===p.id);
  const p=proposal(s),run=evaluate(p);
  assert.equal(run.provenance.inputEdited,false);
  s.command(tenant,{op:"quantum.feedback",runId:run.id,strategy:"stable",actualScore:55,evidenceRef:"fixture-1",operatorVerified:true},actor);
  const same=evaluate(proposal(s,"QUALITY"));
  assert.equal(same.candidates[0].observedTrials,1);
  assert.equal(same.candidates[0].calibratedTargetChance,0.909091);
  const other=evaluate(proposal(s,"profit"));
  assert.equal(other.candidates[0].observedTrials,0);
  const manual=s.command(tenant,{op:"quantum.evaluate",input:p.input},actor).quantumIntelligence.recentRuns.find(r=>r.source==="controller-input");
  assert.equal(manual.candidates[0].observedTrials,0);
});
