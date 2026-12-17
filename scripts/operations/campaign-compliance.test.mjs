import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Operations } from "../../lib/operations/store.mjs";
import { runOnce } from "../../lib/operations/worker.mjs";
import { complianceView,groupTarget,saveGroupRule,recordHistory,complianceCycle } from "../../lib/operations/campaign-compliance.mjs";
import { portfolioAgentGraph } from "../../lib/operations/agent-graph.mjs";
import { effectiveAgent } from "../../lib/operations/subagents.mjs";
const tnt="gulf-wing-cohosting",actor="fixture-controller",account="Fixture Business Page",group="https://www.facebook.com/groups/123456/",second="https://www.facebook.com/groups/987654/",hour=3600000;
process.env.NEXUS_OPERATIONS_ENV="test";
function setup(t){const s=new Operations(mkdtempSync(path.join(tmpdir(),"nexus-compliance-")));t.after(()=>s.close());return s;}
function draft(s,extra={},tenant=tnt){const p={op:"compliance.draft.save",id:"draft-1",revision:0,kind:"group",group:"Fixture Group",target:group,account,intent:"service",body:"Local service question for your rental. We can discuss details with interested owners.",claimsConfirmed:true,claimsRef:"Fixture approved facts",...extra};s.command(tenant,p,actor);return s.get(tenant,"compliance-draft",p.id);}
function rule(s,extra={},tenant=tnt){const p={op:"compliance.rule.save",target:group,group:"Fixture Group",account,membership:"confirmed",permission:"allowed",intents:["service"],minimumHours:720,days:[],observedAt:new Date(Date.now()-1000).toISOString(),historyCheckedAt:new Date(Date.now()-1000).toISOString(),historyConfirmed:true,evidence:"Fixture rule and activity confirmation",revision:0,verified:true,...extra};s.command(tenant,p,actor);return s.list(tenant,"compliance-rule").find(r=>r.target===p.target);}
function view(s,key="draft-1",now=Date.now(),tenant=tnt){return complianceView(s,tenant,now).drafts.find(x=>x.id===key);}
const codes=x=>x.flags.map(f=>f.code);
function hist(s,extra={},tenant=tnt){s.command(tenant,{op:"compliance.history.record",target:group,account,status:"pending",postUrl:group+"permalink/654321/",reference:"fixture",observedAt:new Date(Date.now()-2*hour).toISOString(),source:"Fixture recorded outcome",verified:true,...extra},actor);}
function lead(s,company=tnt,email="contact@example.test",optIn=true){const l=s.command(company,{op:"lead.create",name:"Fixture Contact",email},actor).leads.find(l=>l.email===email);return s.command(company,{...l,op:"lead.save",stage:"qualified",optIn},actor).leads.find(a=>a.id===l.id);}
const fixtureCSV=()=>{
  const csv=(x)=>'"'+String(x??"").replaceAll('"','""')+'"';
  return [["Index","Planned date","Eastern time","Group","Facebook URL","Audience","Provisional short draft","Execution status as of Dec 15","Verified post URL"],
    ["0","2026-12-15","12 pm","Fixture Group",group,"Business",'Quoted, reviewed "service" message',"Submitted — pending admin approval",group+"permalink/123/"],
    ["1","2026-12-15","3 pm","Fixture Group 2",second,"Recruitment","Hiring fixture", "Published — verified live",second+"permalink/456/"],
    ["2","2026-12-16","5 pm","Fixture Group 3","https://www.facebook.com/groups/456789/","Business","Another provisional draft","Not submitted in this session; live verification remains due",""]].map(row=>row.map(csv).join(",")).join("\n");
};
test("registered worker supersedes the planned Facebook compliance node and protects exact group identities",t=>{
  const s=setup(t);assert.equal(s.get(tnt,"agent","campaign-compliance").mode,"supervised");s.tx(()=>s.createTenant("other","Other Company",actor));assert.ok(s.get("other","agent","campaign-compliance"));
  const g=portfolioAgentGraph(s);assert.equal(g.nodes.filter(n=>n.label==="Campaign Compliance"&&n.group==="agent").length,2);assert.ok(!g.nodes.some(n=>n.id==="facebook:compliance"));
  assert.equal(groupTarget("https://m.facebook.com/groups/FixtureSlug"),"https://www.facebook.com/groups/fixtureslug/");
  for(const bad of ["https://facebook.com.evil.test/groups/x/","http://facebook.com/groups/x/","https://facebook.com/groups/x/posts/2/","https://facebook.com/groups/x/?x=1"])assert.throws(()=>groupTarget(bad),/Facebook group/);
});
test("joined status or imported text is not permission; verified current rules and history enable only human review",t=>{
  const s=setup(t);draft(s);assert.equal(view(s).state,"held");assert.ok(codes(view(s)).includes("rules-unverified"));
  rule(s);assert.equal(view(s).state,"ready-for-human-review");
  assert.ok(codes(view(s,"draft-1",Date.now()+25*hour)).includes("history-unverified"));
  assert.ok(codes(view(s,"draft-1",Date.now()+8*24*hour)).includes("rules-unverified"));
  rule(s,{revision:1,permission:"approval-required",observedAt:new Date().toISOString()});assert.equal(view(s).state,"held");assert.ok(codes(view(s)).includes("promotion-not-permitted"));
  assert.throws(()=>rule(s,{revision:1}),/changed/);
});
test("pending and uncertain history prevent retry; a confirmed published outcome binds cadence and exact source duplicate",t=>{
  const s=setup(t);draft(s);rule(s);hist(s);assert.ok(codes(view(s)).includes("history-hold"));
  assert.throws(()=>hist(s,{postUrl:second+"permalink/654321/"}),/matching/);
  hist(s,{status:"published",observedAt:new Date(Date.now()-hour).toISOString(),draftId:"draft-1"});
  assert.ok(!codes(view(s)).includes("history-hold"));assert.ok(codes(view(s)).includes("cadence-hold"));assert.ok(codes(view(s)).includes("historical-duplicate"));
  assert.throws(()=>hist(s,{status:"pending"}),/Older outcome/);
  draft(s,{id:"different",body:"A new topic for later owners, only if permitted."});assert.ok(codes(view(s,"different")).includes("cadence-hold"));
  assert.ok(codes(view(s,"draft-1",Date.now()+31*24*hour)).includes("historical-duplicate"));
  hist(s,{status:"uncertain",postUrl:undefined,reference:"uncertain evidence",observedAt:new Date().toISOString()});assert.ok(codes(view(s,"different")).includes("history-hold"));
});
test("normalized duplicates are detected within groups and across company draft lists; archived drafts are not pending",t=>{
  const s=setup(t),d=draft(s);rule(s);
  s.tx(()=>s.createTenant("other","Other Company",actor));const o=draft(s,{id:"other-copy",body:d.body.toUpperCase()},"other");assert.ok(codes(view(s)).includes("group-duplicate"));
  draft(s,{id:"other-copy",revision:o.revision,body:o.body,archived:true},"other");assert.ok(!codes(view(s)).includes("group-duplicate"));
  const d2=draft(s,{id:"cross-copy",target:second,body:d.body});assert.ok(codes(view(s)).includes("cross-group-copy"));
  draft(s,{id:"cross-copy",target:second,revision:d2.revision,body:"A distinct topic",archived:false});assert.ok(!codes(view(s)).includes("cross-group-copy"));
});
test("historical tracker import is idempotent, preserves pending/published evidence, never invents permissions, and rolls back conflicting rows",t=>{
  const s=setup(t),p={op:"compliance.tracker.import",csv:fixtureCSV(),source:"fixture-tracker",account,observedAt:new Date(Date.now()-hour).toISOString()};
  const v=s.command(tnt,p,actor).campaignCompliance;assert.deepEqual(v.counts,{total:3,held:3,ready:0,archived:0});assert.equal(v.history.length,2);assert.ok(v.drafts.some(d=>d.intent==="recruitment"));
  assert.equal(v.rules.length,0);assert.ok(v.drafts.every(d=>codes(d).includes("rules-unverified")));assert.ok(v.drafts.some(d=>codes(d).includes("history-hold")));
  s.command(tnt,p,actor);assert.equal(complianceView(s,tnt).drafts.length,3);
  assert.throws(()=>s.command(tnt,{...p,csv:p.csv.replace("Hiring fixture","Changed hiring fixture")},actor),/conflicts/);
  assert.equal(complianceView(s,tnt).drafts.length,3);
});
test("contact lane checks portfolio opt-out, actual mailbox, consent and assisted-only Messenger without contacting anyone",t=>{
  const s=setup(t);s.command(tnt,{...s.tenant(tnt),op:"profile.save",mailbox:"sales@example.test"},actor);const l=lead(s);const d=draft(s,{kind:"contact",leadId:l.id,channel:"business-email",account:"sales@example.test",body:"Company message with unsubscribe by reply."});assert.equal(view(s).state,"ready-for-human-review");
  s.tx(()=>s.createTenant("other","Other Company",actor));const o=lead(s,"other");s.command("other",{op:"lead.suppress",id:o.id},actor);assert.ok(codes(view(s)).includes("opted-out"));
  draft(s,{kind:"contact",leadId:l.id,channel:"facebook-messenger",account:"sales@example.test",revision:d.revision,body:"A response"});assert.ok(codes(view(s)).includes("channel-assisted-only"));assert.equal(s.list(tnt,"acquisition-outbound").length,0);
});
test("real worker delegates four named specialists only when needed; review state invalidates when evidence changes",async t=>{
  const s=setup(t);draft(s,{claimsConfirmed:false});hist(s);const l=lead(s,tnt,"no-optin@example.test",false);draft(s,{id:"contact",kind:"contact",leadId:l.id,channel:"facebook-messenger",claimsConfirmed:false});
  s.command(tnt,{op:"agent.save",id:"campaign-compliance",mode:"autonomous",paused:false},actor);
  const q=(dedupe)=>s.tx(()=>s.enqueue(tnt,"campaign-compliance","summary",{},dedupe,actor));q("review-1");let count=0;for(let i=0;i<8;i++){const j=await runOnce(s,"fixture");if(!j)break;assert.equal(j.state,"completed");count++;}assert.equal(count,5);
  const v=complianceView(s,tnt),names=portfolioAgentGraph(s).nodes.map(n=>n.label);for(const name of ["Group Rule Sentinel","Duplicate Guard","Contact Permission Steward","Claim Integrity Reviewer"])assert.ok(names.includes(name));
  assert.equal(v.drafts[0].state,"held");const reviewed=v.drafts.find(d=>d.id==="draft-1").reviewed;assert.equal(reviewed.specialists.rules.name,"Group Rule Sentinel");assert.equal(reviewed.specialists.duplicates.name,"Duplicate Guard");
  q("review-2");assert.equal((await runOnce(s,"fixture")).state,"completed");assert.equal(await runOnce(s,"fixture"),null);
  rule(s);assert.equal(view(s).reviewed,null);assert.ok(!JSON.stringify(portfolioAgentGraph(s)).includes("no-optin@example.test"));
});
