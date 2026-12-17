import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Operations } from "../../lib/operations/store.mjs";
import { runOnce } from "../../lib/operations/worker.mjs";
import { portfolioAgentGraph } from "../../lib/operations/agent-graph.mjs";
import { successView,recordSuccessEvent,successCycle,neededSpecialists } from "../../lib/operations/client-success.mjs";
import { effectiveAgent } from "../../lib/operations/subagents.mjs";
const tenant="gulf-wing-cohosting",actor="fixture-controller",day=86400000;
process.env.NEXUS_OPERATIONS_ENV="test";
function setup(t){
  const root=mkdtempSync(path.join(tmpdir(),"nexus-client-success-")),s=new Operations(root);
  t.after(()=>s.close());return {s,root};
}
function make(s,name="Fixture Client",mail="client@example.test",stage="won",company=tenant,optIn=true){
  const l=s.command(company,{op:"lead.create",name,email:mail},actor).leads.find(l=>l.email===mail);
  return s.command(company,{...l,op:"lead.save",stage,optIn},actor).leads.find(a=>a.id===l.id);
}
function event(s,l,type,reference,extra={},company=tenant){
  const p={op:"success.event.record",leadId:l.id,eventId:type+"-"+reference,type,reference,occurredAt:new Date(Date.now()-3*day).toISOString(),...extra};
  return s.command(company,p,actor);
}
function parent(s,mode="autonomous"){s.command(tenant,{op:"agent.save",id:"client-success",mode,paused:false},actor);}
let counter=0;
function queue(s,id="client-success"){return s.tx(()=>s.enqueue(tenant,id,"summary",{},"success-fixture-"+(++counter),actor));}
async function drain(s,n=8){const jobs=[];for(let i=0;i<n;i++){const j=await runOnce(s,"fixture");if(!j)break;jobs.push(j);}return jobs;}
function task(s,type,company=tenant){return successView(s,company).tasks.find(a=>a.type===type);}
test("registered for every existing or new tenant; no client inferred from mere prospect or handoff",t=>{
  const {s,root}=setup(t);
  assert.equal(s.get(tenant,"agent","client-success").mode,"supervised");
  s.tx(()=>s.createTenant("other-company","Fixture Other",actor));
  assert.equal(s.get("other-company","agent","client-success").name,"Client Success & Retention");
  const l=make(s,"Not yet confirmed","prospect@example.test","qualified");
  assert.throws(()=>event(s,l,"service-completed","job-1"),/won/);
  assert.equal(successView(s,tenant).counts.clients,0);
  // Simulate a database created before this worker was added. Reopen backfills
  // only the missing worker, without changing the prospect or company policy.
  s.db.prepare("DELETE FROM records WHERE tenant=? AND kind='agent' AND id='client-success'").run(tenant);
  const reopened=new Operations(root);try{
    assert.ok(reopened.get(tenant,"agent","client-success"));
    assert.equal(reopened.lead(tenant,l.id).stage,"qualified");
  }finally{reopened.close();}
});
test("real worker registers and names needed specialists, generates scoped tasks and draft guidance",async t=>{
  const {s}=setup(t),l=make(s);
  event(s,l,"service-completed","service-1");
  event(s,l,"renewal-due","agreement-1",{dueAt:new Date(Date.now()+10*day).toISOString()});
  parent(s);queue(s);const jobs=await drain(s);
  assert.equal(jobs.length,4);assert.ok(jobs.every(j=>j.state==="completed"));
  const view=successView(s,tenant);
  assert.equal(view.counts.clients,1);assert.equal(view.counts.due,3);assert.equal(view.counts.concerns,0);
  for(const [type,name] of [["welcome","Welcome Navigator"],["checkin","Experience Steward"],["renewal","Renewal Compass"]]){
    assert.equal(task(s,type).reviewedBy,name);assert.match(task(s,type).draft,/Fixture Client/);
  }
  const graph=portfolioAgentGraph(s);for(const name of ["Client Success & Retention","Welcome Navigator","Experience Steward","Renewal Compass"])assert.ok(graph.nodes.some(n=>n.label===name));
  assert.ok(!JSON.stringify(graph).includes("client@example.test"));assert.equal(s.list(tenant,"conversation").length,0);assert.equal(s.list(tenant,"acquisition-outbound").length,0);
  queue(s);assert.equal((await drain(s)).length,1);assert.equal(successView(s,tenant).tasks.length,3);
});
test("confirmed-onboarding and concern resolution close exact work; complaints supersede routine drafts",async t=>{
  const {s}=setup(t),l=make(s);parent(s);
  event(s,l,"service-completed","service-2");queue(s);await drain(s);
  assert.ok(task(s,"checkin").draft);
  event(s,l,"concern-opened","ticket-1");
  assert.equal(task(s,"checkin").draft,null);assert.equal(task(s,"welcome").draft,null);
  queue(s);await drain(s);
  assert.equal(task(s,"concern").reviewedBy,"Service Recovery Sentinel");assert.equal(task(s,"concern").draft,null);
  assert.equal(task(s,"checkin").state,"cancelled");
  assert.throws(()=>event(s,l,"concern-resolved","not-the-ticket"),/existing documented concern/);
  event(s,l,"concern-resolved","ticket-1",{occurredAt:new Date().toISOString()});
  event(s,l,"onboarding-confirmed","onboarding");
  queue(s);await drain(s);
  assert.equal(task(s,"welcome").state,"completed");assert.equal(task(s,"concern").state,"completed");
  assert.equal(task(s,"checkin").state,"open");assert.ok(task(s,"checkin").draft);
});
test("cross-subsidiary opt-out and ended status hide drafts immediately and preserve internal concern",async t=>{
  const {s}=setup(t),l=make(s);parent(s);
  event(s,l,"service-completed","service-3");queue(s);await drain(s);
  s.tx(()=>s.createTenant("other-company","Fixture Other",actor));
  const other=make(s,"Same contact","client@example.test","won","other-company");
  s.command("other-company",{op:"lead.suppress",id:other.id},actor);
  assert.equal(task(s,"checkin").draft,null);assert.equal(task(s,"welcome").draft,null);
  event(s,l,"concern-opened","private-issue");queue(s);await drain(s);
  assert.equal(task(s,"concern").state,"open");assert.equal(task(s,"checkin").state,"cancelled");
  event(s,l,"client-ended","closed");assert.equal(successView(s,tenant).counts.clients,0);
  queue(s);await drain(s);assert.equal(task(s,"concern").state,"cancelled");
  assert.throws(()=>event(s,l,"service-completed","after-termination"),/closed/);
});
test("event idempotency, actual dates, scoped evidence, and task completion revision",async t=>{
  const {s}=setup(t),l=make(s);parent(s);
  const at=new Date(Date.now()-3*day).toISOString();
  event(s,l,"service-completed","service-4",{occurredAt:at});event(s,l,"service-completed","service-4",{occurredAt:at});
  assert.equal(s.list(tenant,"success-event").length,1);
  assert.throws(()=>event(s,l,"service-completed","service-4",{occurredAt:at,note:"changed"}),/different evidence/);
  assert.throws(()=>event(s,l,"service-completed","future",{occurredAt:new Date(Date.now()+day).toISOString()}),/after they occur/);
  assert.throws(()=>event(s,l,"renewal-due","missing"),/renewal date/);
  s.tx(()=>s.createTenant("other-company","Fixture Other",actor));
  assert.throws(()=>event(s,l,"service-completed","foreign",{},"other-company"),/not found/);
  queue(s);await drain(s);const a=task(s,"checkin");
  assert.throws(()=>s.command(tenant,{op:"success.task.complete",id:a.id,revision:a.revision-1,note:"reviewed"},actor),/changed/);
  s.command(tenant,{op:"success.task.complete",id:a.id,revision:a.revision,note:"Internal review recorded"},actor);
  queue(s);await drain(s);assert.equal(task(s,"checkin").state,"completed");
});
test("supervised mode obtains a separate approval for each delegated specialist; pauses prevent processing",async t=>{
  const {s}=setup(t);make(s);const j=queue(s);assert.equal(j.state,"approval");
  const a=s.snapshot(tenant).approvals.find(a=>a.job===j.id);
  s.command(tenant,{op:"approval.decide",id:a.id,allow:true},actor);
  const root=await runOnce(s,"fixture");assert.equal(root.state,"completed");
  const child=s.snapshot(tenant).agents.find(a=>a.name==="Welcome Navigator");
  assert.ok(child);assert.equal(s.snapshot(tenant).approvals.find(a=>a.jobDetails.agent===child.id).jobDetails.state,"approval");
  assert.equal(task(s,"welcome").reviewedBy,null);
  s.command(tenant,{op:"agent.save",id:"client-success",mode:"supervised",paused:true},actor);
  assert.equal(effectiveAgent(s,tenant,child.id).paused,true);
  assert.equal(await runOnce(s,"fixture"),null);
});
test("future confirmed renewal and fresh service record do not produce a premature outbound draft or helper",t=>{
  const {s}=setup(t),l=make(s);
  event(s,l,"renewal-due","future-agreement",{dueAt:new Date(Date.now()+90*day).toISOString()});
  event(s,l,"service-completed","fresh-job",{occurredAt:new Date().toISOString()});
  const agent=effectiveAgent(s,tenant,"client-success");
  s.tx(()=>successCycle(s,tenant,agent));
  assert.deepEqual(neededSpecialists(s,tenant),["welcome"]);
  for(const kind of ["checkin","renewal"]){assert.equal(task(s,kind).due,false);assert.equal(task(s,kind).draft,null);}
});
