import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Operations} from "../../lib/operations/store.mjs";
import {portfolioAgentGraph} from "../../lib/operations/agent-graph.mjs";
import {runOnce} from "../../lib/operations/worker.mjs";
import {fundingView,recordFundingEvidence,discoverFederalFunding,fundingCycle} from "../../lib/operations/funding-intelligence.mjs";
const t="gulf-wing-cohosting",bill="grant-funding";
const setup=()=>{const root=mkdtempSync(join(tmpdir(),"funding-test-"));const s=new Operations(root);return {s,close(){s.close();rmSync(root,{recursive:true,force:true})}}};
const proof=(now=Date.now())=>({op:"funding.evidence.record",id:"business-freedom",cycle:"test-round",source:"https://example.test/program",observedAt:new Date(now-1000).toISOString(),revision:0,deadline:"2099-12-31",open:true,eligible:true,free:true,noMatch:true,noBilling:true,factsVerified:true,requirements:"Synthetic questions",attested:true});
test("Funding agent registers in existing and newly created companies and portfolio graph",()=>{
 const {s,close}=setup();try{
 assert.equal(s.snapshot(t).fundingIntelligence.counts.leads,16);
 s.command(t,{op:"tenant.create",id:"test-company",name:"Test company"},"tester");
 assert.equal(s.get("test-company","agent",bill).name,"Grant · Funding Intelligence");
 assert.ok(portfolioAgentGraph(s).nodes.some(n=>n.id==="ops:"+t+":"+bill));
 assert.ok(portfolioAgentGraph(s).edges.some(e=>e.target==="ops:"+t+":"+bill));
 assert.equal(s.get(t,"agent",bill).mode,"supervised");
 }finally{close()}
});
test("evidence, eligibility, deadline, stale data, fees and tenant isolation",()=>{
 const {s,close}=setup();try{
 const now=Date.now();let p=s.tenant(t);s.put(t,"tenant","profile",{...p,facts:"Synthetic current entity facts"});
 s.command(t,{op:"tenant.create",id:"test-company",name:"Test"},"tester");
 assert.throws(()=>s.command(t,{...proof(now),attested:false},"tester"));
 s.command(t,proof(now),"tester");
 assert.equal(fundingView(s,t,now).rows.find(r=>r.id==="business-freedom").state,"draft-ready");
 assert.equal(fundingView(s,"test-company",now).counts.draftReady,0);
 assert.equal(fundingView(s,t,now+8*86400000).counts.draftReady,0);
 assert.throws(()=>s.command(t,proof(now),"tester"));
 s.command(t,{...proof(now),revision:1,observedAt:new Date(now-500).toISOString(),free:false},"tester");
 assert.equal(fundingView(s,t,now).rows.find(r=>r.id==="business-freedom").state,"blocked");
 }finally{close()}
});
test("recorded receipt suppresses same-cycle drafting, preserves history and rejects duplicates",()=>{
 const {s,close}=setup();try{
 s.put(t,"tenant","profile",{...s.tenant(t),facts:"Synthetic facts"});s.command(t,proof(),"tester");
 const receipt={op:"funding.receipt.record",id:"business-freedom",cycle:"test-round",state:"submitted",reference:"synthetic receipt",attested:true,revision:0};
 s.command(t,receipt,"tester"); assert.equal(fundingView(s,t).rows.find(r=>r.id==="business-freedom").state,"owner-reported-submitted");
 assert.throws(()=>s.command(t,receipt,"tester"));
 s.command(t,{...receipt,state:"awarded",revision:1},"tester");
 assert.throws(()=>s.command(t,{...receipt,state:"submitted",revision:2},"tester"));
 }finally{close()}
});
test("federal public search is opt-in, bounded, no entity payload, and fail-closed",async()=>{
 const {s,close}=setup();try{
 let calls=0; const f=async(url,o)=>{calls++;assert.equal(url,"https://api.grants.gov/v1/api/search2");assert.equal(o.redirect,"error");assert.deepEqual(Object.keys(JSON.parse(o.body)).sort(),["keyword","oppStatuses","rows"]);return Response.json({errorcode:0,data:{oppHits:[{id:"42",title:"Test funding",oppStatus:"posted",agencyName:"Test agency",closeDate:"01/01/2099"},{id:"invalid",title:"Ignored",oppStatus:"posted"}]}})};
 assert.equal(await discoverFederalFunding(s,t,{fetcher:f}),null);assert.equal(calls,0);
 s.put(t,"tenant","profile",{...s.tenant(t),domains:["api.grants.gov"]});
 const r=await discoverFederalFunding(s,t,{fetcher:f});assert.equal(r.state,"received");assert.equal(r.rows.length,1);
 fundingCycle(s,t,{name:"Grant · Funding Intelligence"},Date.now(),r);
 assert.equal(fundingView(s,t).rows.find(x=>x.id==="federal-42").state,"research-required");
 assert.equal(await discoverFederalFunding(s,t,{fetcher:f}),null);assert.equal(calls,1);
 const later=Date.now()+3600001;
 const failure=await discoverFederalFunding(s,t,{now:later,fetcher:async()=>{throw Error("offline")}});
 fundingCycle(s,t,{name:"Grant · Funding Intelligence"},later,failure);
 assert.equal(fundingView(s,t,later).discovery.state,"unavailable");
 assert.ok(fundingView(s,t,later).rows.some(x=>x.id==="federal-42"));
 }finally{close()}
});
test("existing worker honors approval, schedule and pause",async()=>{
 const {s,close}=setup();try{
 s.command(t,{op:"job.create",agent:bill,action:"summary",payload:{},dedupe:"funding-run"},"tester");
 const q=s.snapshot(t);const a=q.approvals.find(x=>x.job===q.jobs.find(j=>j.agent===bill).id);assert.ok(a);
 s.command(t,{op:"approval.decide",id:a.id,allow:true},"tester");
 const j=await runOnce(s,"test-worker");assert.equal(j.state,"completed");assert.equal(j.result.submittedByAgent,0);
 assert.equal(s.get(t,"summary",bill).counts.leads,16);
 s.command(t,{op:"schedule.save",agent:bill,minutes:1440,enabled:true,payload:{}},"tester");
 assert.equal(s.get(t,"schedule",bill).enabled,true);
 s.command(t,{op:"pause",global:true,paused:true},"tester");
 assert.equal(await runOnce(s,"test-worker"),null);
 }finally{close()}
});
