import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Operations } from "../../lib/operations/store.mjs";
import { runOnce } from "../../lib/operations/worker.mjs";
import { acquisitionCycle, discoverCandidates } from "../../lib/operations/client-acquisition.mjs";
import { hash } from "../../lib/operations/csv.mjs";
const company = "gulf-wing-cohosting";
const owner = "fixture-controller";
process.env.NEXUS_OPERATIONS_ENV = "test";
function setup(t) {
  const root = mkdtempSync(path.join(tmpdir(), "nexus-acquisition-"));
  let s = new Operations(root);
  t.after(() => s.close());
  configure(s, company);
  return s;
}
function configure(s, t) {
  s.command(t, { ...s.tenant(t), op:"profile.save", mailbox:"sales@example.test",
    territory:"Fixture County", services:"Vacation rental turnover; Marine interior cleaning" }, owner);
}
function observe(s, t=company, extra={}) {
  s.command(t, {op:"acquisition.observe",records:[{name:"Fixture Property Manager",
    email:"business@example.test",location:"Fixture County",segment:"hospitality",
    offer:"Vacation rental turnover",detail:"multiple short-term rentals",
    sourceUrl:"https://directory.example.test/fixture",businessContactConfirmed:true,...extra}]},owner);
  return s.list(t,"lead")[0];
}
function qualified(s,t=company) {
  const l = observe(s,t);
  s.command(t,{...l,op:"lead.save",owner:"Sales",stage:"qualified",
    facts:{intent:true,local:true,fit:true,potential:true,quality:true}},owner);
  return s.lead(t,l.id);
}
function prepared(s,t=company) {
  const l = qualified(s,t);
  const c = s.tx(()=>s.draft(t,l.id));
  s.command(t,{op:"draft.approve",id:c.id},owner);
  return l;
}
const receipt = (s,l,step=0,state="confirmed",ref="receipt-0") =>
  s.command(company,{op:"acquisition.receipt",leadId:l.id,step,state,receipt:ref},owner);
function due(s,l) {
  const thread = s.get(company,"acquisition-thread",l.id);
  s.tx(()=>s.put(company,"acquisition-thread",l.id,{...thread,nextAt:Date.now()-1}));
}
function review(s,l,step) {
  const {draft}=s.get(company,"acquisition-thread",l.id);
  s.command(company,{op:"acquisition.followup.review",leadId:l.id,step,digest:hash(draft.body)},owner);
}
test("new worker is registered supervised and a worker job generates scoped research plans",async t=>{
  const s=setup(t);
  const a=s.get(company,"agent","client-acquisition");
  assert.equal(a.mode,"supervised");
  s.command(company,{op:"agent.save",id:a.id,mode:"autonomous",paused:false},owner);
  s.command(company,{op:"job.create",agent:a.id,action:"summary",payload:{},dedupe:"fixture-acq"},owner);
  const job=await runOnce(s,"fixture-worker");
  assert.equal(job.state,"completed");
  assert.equal(job.result.researchPlan.length,2);
  assert.match(job.result.mode,/assisted-only/);
});
test("reviewed contacts only, approved offers only, exact-source duplicate is idempotent",t=>{
  const s=setup(t);
  assert.throws(()=>observe(s,company,{businessContactConfirmed:false}),/reviewed/);
  assert.throws(()=>observe(s,company,{offer:"Unapproved"}),/approved/);
  const l=observe(s);
  assert.equal(observe(s).id,l.id);
  assert.equal(s.list(company,"acquisition-evidence").length,1);
});
test("draft is tailored to evidence and requires review; generic lead flow remains separate",t=>{
  const s=setup(t);
  const l=qualified(s);
  const c=s.tx(()=>s.draft(company,l.id));
  assert.match(c.body,/multiple short-term rentals/);
  assert.match(c.body,/turnover cadence/);
  assert.equal(c.delivery,"draft-only");
  assert.equal(c.requiresApproval,true);
  assert.throws(()=>receipt(s,l),/Approve/);
});
test("confirmed receipt enables bounded follow-ups; repeated sweep and receipt do not duplicate",t=>{
  const s=setup(t);
  const l=prepared(s);
  receipt(s,l); receipt(s,l);
  assert.equal(s.tx(()=>acquisitionCycle(s,company)).followUpDrafts.length,0);
  due(s,l);
  const first=s.tx(()=>acquisitionCycle(s,company)).followUpDrafts;
  assert.equal(first[0].step,1);
  assert.deepEqual(first,s.tx(()=>acquisitionCycle(s,company)).followUpDrafts);
  assert.throws(()=>receipt(s,l,1,"confirmed","receipt-1"),/due follow-up/);
  review(s,l,1);
  receipt(s,l,1,"confirmed","receipt-1");
  due(s,l);
  assert.equal(s.tx(()=>acquisitionCycle(s,company)).followUpDrafts[0].step,2);
  review(s,l,2);
  receipt(s,l,2,"confirmed","receipt-2");
  assert.equal(s.tx(()=>acquisitionCycle(s,company)).followUpDrafts.length,0);
  assert.equal(s.list(company,"acquisition-receipt").length,3);
});
test("uncertain delivery is held; no automatic retry or next step",t=>{
  const s=setup(t);
  const l=prepared(s);
  receipt(s,l,0,"uncertain","uncertain-0");
  assert.equal(s.tx(()=>acquisitionCycle(s,company)).followUpDrafts.length,0);
  assert.throws(()=>receipt(s,l,1,"confirmed","bad"),/Reconcile/);
  receipt(s,l,0,"confirmed","reconciled-0");
  assert.equal(s.get(company,"acquisition-thread",l.id).state,"confirmed");
});
test("reply before a pending follow-up stops it and prepares a reply draft once",t=>{
  const s=setup(t);
  const l=prepared(s);
  receipt(s,l); due(s,l); s.tx(()=>acquisitionCycle(s,company));
  const reply={op:"acquisition.reply", leadId:l.id,event:"email-1",message:"Can you quote?",disposition:"price"};
  s.command(company,reply,owner); s.command(company,reply,owner);
  assert.equal(s.get(company,"acquisition-thread",l.id).state,"stopped");
  assert.equal(s.tx(()=>acquisitionCycle(s,company)).followUpDrafts.length,0);
  assert.equal(s.list(company,"acquisition-reply").length,1);
  assert.equal(s.list(company,"acquisition-reply")[0].handoff,true);
  assert.throws(()=>receipt(s,l,1,"confirmed","late"),/no longer eligible/);
});
test("duplicate portfolio pitch and opt-out block other subsidiary acquisition drafts",t=>{
  const s=setup(t);
  const l=prepared(s);
  const other="fixture-subsidiary";
  s.command(company,{op:"tenant.create",id:other,name:"Fixture Subsidiary"},owner);
  configure(s,other);
  const l2=qualified(s,other);
  assert.throws(()=>s.tx(()=>s.draft(other,l2.id)),/already engaged/);
  s.command(company,{op:"acquisition.reply",leadId:l.id,event:"out",message:"Remove me",disposition:"opt-out"},owner);
  assert.equal(s.suppressed(company,s.lead(company,l.id)),true);
  assert.throws(()=>s.tx(()=>s.draft(other,l2.id)),/already engaged/);
});
test("global pause blocks receipt and ingestion",t=>{
  const s=setup(t);
  const l=prepared(s);
  s.command(company,{op:"pause",global:true,paused:true},owner);
  assert.throws(()=>receipt(s,l),/paused/);
  assert.throws(()=>observe(s),/paused/);
});
test("optional public search returns only unverified candidates from fixed local provider",async t=>{
  const s=setup(t);
  let calls=0;
  const result=await discoverCandidates(s.tenant(company),{
    env:{NEXUS_ACQUISITION_SEARCH:"enabled",GW_NEXUS_SEARXNG_PORT:"8888"},
    fetch:async url=>{
      calls++;
      assert.equal(url.origin,"http://127.0.0.1:8888");
      return new Response(JSON.stringify({results:[
        {title:"Fixture manager",url:"https://manager.example.test",content:"Public source snippet"},
        {title:"Invalid",url:"file:///etc/passwd",content:"Invalid source"},
      ]}));
    },
  });
  assert.equal(calls,2);
  assert.equal(result.candidates.length,1);
  assert.equal(result.candidates[0].state,"unverified-search-candidate");
  assert.equal(s.list(company,"lead").length,0);
});
