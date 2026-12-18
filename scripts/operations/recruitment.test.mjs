import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync} from "node:fs";
import path from "node:path";
import {tmpdir} from "node:os";
import {Operations} from "../../lib/operations/store.mjs";
import {runOnce} from "../../lib/operations/worker.mjs";
import {recordRecruitmentEvent,reviewRecruitmentEvent,prepareRecruitmentDraft,recruitmentView,recruitmentCycle,recruitmentSpecialists} from "../../lib/operations/recruitment.mjs";
import {saveManagerPlan,queueManagerHandoff} from "../../lib/operations/campaign-manager.mjs";
import {portfolioAgentGraph} from "../../lib/operations/agent-graph.mjs";
import {normalizeGraph,networkLayout} from "../../public/neural-agent-network.mjs";
const tenant="gulf-wing-cohosting",actor="fixture-controller",now=Date.parse("2026-12-18T12:00:00Z");
process.env.NEXUS_OPERATIONS_ENV="test";
function setup(t){const s=new Operations(mkdtempSync(path.join(tmpdir(),"nexus-recruitment-")));t.after(()=>s.close());return s;}
const base={op:"recruitment.event.record",channel:"facebook-messenger",accountKey:"fixture-account",sourceEventId:"message-1",applicantKey:"applicant-1",campaignId:null,planRevision:null,role:"crew",zone:"zone-1",language:"en",topic:"interest",receivedAt:"2026-12-18T10:00:00Z",verified:true};
const record=(s,p={},t=tenant)=>s.tx(()=>recordRecruitmentEvent(s,t,{...base,...p},actor,now));
const view=s=>recruitmentView(s,tenant,now);
const draft=(s,event,confirm=true)=>s.tx(()=>prepareRecruitmentDraft(s,tenant,{op:"recruitment.draft.prepare",eventId:event.id,confirm},actor,now));
test("verified source identity, duplicate-safe intake, reject more personal fields and future events",t=>{
  const s=setup(t),a=record(s);assert.equal(record(s).id,a.id);
  assert.equal(view(s).counts.responses,1);
  for(const p of [{role:"supervisor"},{verified:false},{language:"guessed"},{receivedAt:"2099-12-18T10:00:00Z"},{name:"never-store"},{message:"never-store"}])assert.throws(()=>record(s,p));
  assert.equal(view(s).coverage.messenger,"not-connected");assert.equal(view(s).sent,0);
});
test("authorized separate sources, explicit applicant reference and company boundaries",t=>{
  const s=setup(t);record(s);record(s,{channel:"facebook-group",sourceEventId:"comment-1"});
  assert.deepEqual([view(s).counts.messenger,view(s).counts.groups,view(s).counts.applicantReferences],[1,1,1]);
  s.tx(()=>s.createTenant("fixture-other","Other company",actor));record(s,{},"fixture-other");
  assert.equal(view(s).counts.responses,2);assert.equal(recruitmentView(s,"fixture-other",now).counts.responses,1);
  const summary=recruitmentCycle(s,tenant,{name:"Messenger",taskKey:"messenger"},now);
  assert.equal(summary.queue.length,1);assert.ok(!JSON.stringify(summary).includes("applicant-1"));assert.ok(!JSON.stringify(summary).includes("fixture-account"));
});
test("private bilingual drafts require confirmation, review not a decision, stale message and opt-out hold",t=>{
  const s=setup(t),a=record(s);assert.throws(()=>draft(s,a,false),/Confirm/);
  const d=draft(s,a);assert.equal(d.state,"private-draft");assert.equal(draft(s,a).id,d.id);
  const review=s.tx(()=>reviewRecruitmentEvent(s,tenant,{eventId:a.id,confirm:true},actor,now));
  assert.equal(review.id,a.id);assert.equal(view(s).counts.unreviewed,0);assert.equal(view(s).decisionsMade,0);
  const b=record(s,{sourceEventId:"message-2",language:"es",receivedAt:"2026-12-18T11:00:00Z"});
  assert.throws(()=>draft(s,a),/newer-inquiry/);assert.match(draft(s,b).body,/Gracias/);
  record(s,{channel:"facebook-group",sourceEventId:"comment-withdrawal",topic:"withdrawal",receivedAt:"2026-12-18T11:30:00Z"});
  assert.equal(view(s).counts.withdrawals,1);assert.ok(view(s).responses.every(r=>r.status==="withdrawal-hold"&&r.draft===null));assert.throws(()=>draft(s,b),/withdrawal-hold/);
});
test("unknown language and paused agent hold drafts",t=>{
  const s=setup(t),a=record(s,{language:"unknown"});assert.throws(()=>draft(s,a),/language-review/);
  const b=record(s,{sourceEventId:"message-2",applicantKey:"applicant-2"});
  s.command(tenant,{op:"agent.save",id:"recruitment",mode:"supervised",paused:true},actor);
  assert.throws(()=>draft(s,b),/unavailable/);
});
test("campaign linkage and explicit internal handoff use current reviewed revision",t=>{
  const s=setup(t);
  const p=s.tx(()=>saveManagerPlan(s,tenant,{op:"campaign-manager.plan.save",id:"fixture-recruitment",revision:0,title:"Fixture recruiting",objective:"recruitment",channel:"facebook",audienceKey:"crew",offerKey:"crew",startAt:"2026-12-18T10:00:00Z",endAt:"2026-12-20T14:00:00Z",status:"reviewed",draftIds:[]},actor,now));
  assert.throws(()=>record(s,{campaignId:p.id,planRevision:0}),/revision/);
  record(s,{campaignId:p.id,planRevision:p.revision});
  const handoff=s.tx(()=>queueManagerHandoff(s,tenant,{op:"campaign-manager.handoff.queue",id:p.id,revision:p.revision,phase:"recruitment",confirm:true},actor,now));
  assert.equal(s.job(tenant,handoff.jobId).agent,"recruitment");assert.equal(s.job(tenant,handoff.jobId).state,"approval");
});
test("real worker and four delegated specialists share every neural view without fake planned duplicates",async t=>{
  const s=setup(t);record(s);s.command(tenant,{op:"agent.save",id:"recruitment",mode:"autonomous",paused:false},actor);
  s.tx(()=>s.enqueue(tenant,"recruitment","summary",{},"fixture-recruitment-job",actor));
  let count=0;for(let i=0;i<8;i++){const j=await runOnce(s,"recruitment-fixture");if(!j)break;assert.equal(j.state,"completed");count++;}
  assert.equal(count,5);assert.equal(s.get(tenant,"summary","recruitment").sent,0);
  const graph=normalizeGraph(portfolioAgentGraph(s));assert.ok(!graph.nodes.some(n=>n.id==="facebook:recruitment"));
  const root=graph.nodes.find(n=>n.label==="Recruitment Agent"&&n.group==="agent");assert.ok(root);
  for(const name of Object.values(recruitmentSpecialists)){const child=graph.nodes.find(n=>n.label===name);assert.ok(child);assert.equal(child.group,"subagent");assert.ok(graph.edges.some(e=>e.source===root.id&&e.target===child.id&&e.type==="delegates"));}
  assert.ok(graph.edges.some(e=>e.source==="ops:"+tenant+":campaign-manager"&&e.target===root.id&&e.type==="role"));
  for(const mode of ["Core","Galaxy","Graph"])assert.equal(Object.keys(networkLayout(graph,mode,390,270)).length,graph.nodes.length);
});
