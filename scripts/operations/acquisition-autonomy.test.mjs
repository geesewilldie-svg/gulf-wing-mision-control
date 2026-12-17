import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Operations } from "../../lib/operations/store.mjs";
import { saveSecret } from "../../lib/operations/vault.mjs";
import { autonomousCycle, classifyReply, activeCampaign } from "../../lib/operations/acquisition-autonomy.mjs";
import { GmailAcquisitionAdapter, mimeMessage } from "../../lib/operations/acquisition-gmail.mjs";
import { hash } from "../../lib/operations/csv.mjs";
import { runOnce } from "../../lib/operations/worker.mjs";
const tnt="gulf-wing-cohosting", actor="fixture-controller";
process.env.NEXUS_OPERATIONS_ENV="test";
function setup(t,options={}) {
  const s=new Operations(mkdtempSync(path.join(tmpdir(),"nexus-autonomy-")));
  t.after(()=>s.close());
  s.command(tnt,{...s.tenant(tnt),op:"profile.save",mailbox:"sales@example.test",territory:"Fixture County",
    services:"Vacation rental turnover"},actor);
  s.command(tnt,{op:"agent.save",id:"client-acquisition",mode:"autonomous",paused:false},actor);
  saveSecret(s,tnt,"fixture-gmail",JSON.stringify({clientId:"fixture",refreshToken:"fixture"}));
  if (options.campaign!==false) s.command(tnt,{op:"acquisition.campaign.save",enabled:true,authorized:true,channel:"gmail",
    offers:["Vacation rental turnover"],areas:["Fixture County"],dailyLimit:options.dailyLimit||5,totalLimit:10,
    endAt:new Date(Date.now()+5*86400000).toISOString(),postalAddress:"123 Example Road, Fixture County",
    rulesVerified:true,credentialRef:"fixture-gmail",allowReviewedColdEmail:options.cold!==false,allowRoutineReplies:true},actor);
  if (options.lead!==false) observe(s,options.email||"info@manager.example.test");
  return s;
}
function observe(s, email) {
  s.command(tnt,{op:"acquisition.observe",records:[{name:"Fixture Manager",email,
    location:"Fixture County",segment:"hospitality",offer:"Vacation rental turnover",detail:"a portfolio of vacation rentals",
    sourceUrl:"https://manager.example.test/contact",businessContactConfirmed:true}]},actor);
  return s.list(tnt,"lead").find(l=>l.email===email);
}
function fixture() {
  const messages=[], deliveries=[], inbound=[];
  let failure=false, reconciled=null, mailbox="sales@example.test", calls=0;
  const adapter={
    async profile(){return mailbox;},
    async fromContact(contact){return inbound.filter(x=>x.sender===contact).map(m=>({id:m.id,threadId:m.threadId}));},
    async thread(id){return messages.concat(inbound).filter(x=>x.threadId===id);},
    async message(id){return inbound.find(x=>x.id===id);},
    async send(m){
      calls++;
      if (failure) throw Error("provider timeout");
      const id="sent-"+calls, threadId=m.threadId||"thread-"+calls;
      deliveries.push({...m,id,threadId});
      messages.push({id,threadId,sender:m.from,sent:true,body:m.body,messageId:m.messageId,date:Date.now()});
      return {id,threadId};
    },
    async reconcile(){return reconciled;},
  };
  return {adapter,deliveries,inbound,setFailure:v=>failure=v,setMailbox:v=>mailbox=v,
    setReceipt:v=>reconciled=v,calls:()=>calls};
}
function due(s,l) {
  const th=s.get(tnt,"acquisition-thread",l.id);
  s.tx(()=>s.put(tnt,"acquisition-thread",l.id,{...th,nextAt:Date.now()-1}));
}
const run=(s,f)=>autonomousCycle(s,tnt,{adapter:f.adapter});
test("explicit campaign scope, zero budget and sender identity gates",async t=>{
  const s=setup(t,{campaign:false}),f=fixture();
  assert.equal((await run(s,f)).state,"campaign-inactive");
  assert.equal(f.calls(),0);
  assert.throws(()=>s.command(tnt,{op:"acquisition.campaign.save",enabled:true,authorized:false},actor),/authorization/);
});
test("initial message uses reviewed evidence, scope, address, disclosure, and opt-out; no duplicate sends",async t=>{
  const s=setup(t),f=fixture();
  assert.equal(s.get(tnt,"schedule","client-acquisition").minutes,30);
  assert.equal(s.get(tnt,"schedule","client-acquisition").enabled,true);
  f.setMailbox("another@example.test");
  assert.equal((await run(s,f)).state,"sender-mismatch");
  f.setMailbox("sales@example.test");
  const result=await run(s,f);
  assert.equal(result.state,"confirmed");
  assert.equal(f.calls(),1);
  assert.match(f.deliveries[0].body,/portfolio of vacation rentals/);
  assert.match(f.deliveries[0].body,/123 Example Road/);
  assert.match(f.deliveries[0].body,/Commercial outreach/);
  assert.match(f.deliveries[0].body,/unsubscribe/);
  assert.equal(s.list(tnt,"lead")[0].facts.intent,false);
  assert.equal(s.list(tnt,"lead")[0].score,50);
  await run(s,f); assert.equal(f.calls(),1);
});
test("autonomous initial plus two timed threaded follow-ups; no fourth message",async t=>{
  const s=setup(t),f=fixture();
  await run(s,f); const l=s.list(tnt,"lead")[0];
  due(s,l); await run(s,f);
  due(s,l); await run(s,f);
  assert.equal(f.calls(),3);
  assert.equal(f.deliveries[1].threadId,f.deliveries[0].threadId);
  assert.equal(f.deliveries[1].inReplyTo,f.deliveries[0].messageId);
  assert.equal(f.deliveries[2].threadId,f.deliveries[0].threadId);
  await run(s,f); assert.equal(f.calls(),3);
});
test("inbound negative reply suppresses contact before due follow-up, deduplicates event",async t=>{
  const s=setup(t),f=fixture();
  await run(s,f); const l=s.list(tnt,"lead")[0]; due(s,l);
  f.inbound.push({id:"reply-1",threadId:f.deliveries[0].threadId,sender:l.email,body:"Unsubscribe me.",
    sent:false,date:Date.now(),messageId:"<reply1@example.test>"});
  await run(s,f); await run(s,f);
  assert.equal(f.calls(),1);
  assert.equal(s.suppressed(tnt,l),true);
  assert.equal(s.list(tnt,"acquisition-reply").length,1);
});
test("clear positive reply receives one scoped routine response in the same thread",async t=>{
  const s=setup(t),f=fixture(); await run(s,f);
  const l=s.list(tnt,"lead")[0], thread=f.deliveries[0].threadId;
  f.inbound.push({id:"yes",threadId:thread,sender:l.email,body:"Yes, we are interested!",sent:false,
    date:Date.now(),messageId:"<yes@example.test>"});
  assert.equal((await run(s,f)).state,"confirmed");
  assert.equal(f.deliveries[1].inReplyTo,"<yes@example.test>");
  assert.match(f.deliveries[1].body,/turnover cadence/);
  await run(s,f); assert.equal(f.calls(),2);
  assert.equal(s.get(tnt,"acquisition-thread",l.id).state,"stopped");
});
test("quote question escalates and no follow-up is sent",async t=>{
  const s=setup(t),f=fixture(); await run(s,f);
  const l=s.list(tnt,"lead")[0]; due(s,l);
  f.inbound.push({id:"price",threadId:f.deliveries[0].threadId,sender:l.email,body:"How much is this?",
    sent:false,date:Date.now(),messageId:"<price@example.test>"});
  assert.equal((await run(s,f)).state,"inbound-recorded-review");
  assert.equal(f.calls(),1);
  assert.equal(s.list(tnt,"acquisition-reply")[0].handoff,true);
});
test("uncertain provider send never retries; confirmation only after provider reconciliation",async t=>{
  const s=setup(t),f=fixture(); f.setFailure(true);
  assert.equal((await run(s,f)).state,"uncertain-hold");
  assert.equal(f.calls(),1);
  f.setFailure(false);
  assert.equal((await run(s,f)).state,"uncertain-hold");
  assert.equal(f.calls(),1);
  f.setReceipt({id:"recovered-1",threadId:"recovered-thread"});
  assert.equal((await run(s,f)).state,"reconciled");
  assert.equal(s.list(tnt,"acquisition-outbound")[0].state,"confirmed");
  assert.equal(f.calls(),1);
});
test("limits, pause and profile mutation stop future sends",async t=>{
  const s=setup(t,{dailyLimit:1}),f=fixture();
  await run(s,f);
  due(s,s.list(tnt,"lead")[0]);
  assert.equal((await run(s,f)).state,"campaign-limit");
  s.command(tnt,{op:"pause",global:true,paused:true},actor);
  assert.equal((await run(s,f)).state,"campaign-inactive");
  assert.equal(f.calls(),1);
});
test("expired campaign monitors existing thread for opt-out but cannot send",async t=>{
  const s=setup(t),f=fixture(); await run(s,f);
  const l=s.list(tnt,"lead")[0], c=s.get(tnt,"acquisition-campaign","active");
  s.tx(()=>s.put(tnt,"acquisition-campaign","active",{...c,endAt:Date.now()-1}));
  assert.equal(activeCampaign(s,tnt),null);
  f.inbound.push({id:"late-optout",threadId:f.deliveries[0].threadId,sender:l.email,body:"Remove me",
    sent:false,date:Date.now(),messageId:"<late@example.test>"});
  assert.equal((await run(s,f)).state,"post-campaign-inbox-monitoring");
  assert.equal(s.suppressed(tnt,l),true);
  assert.equal(f.calls(),1);
});
test("test environment cannot make real provider calls and non-opted-in cold contacts remain held",async t=>{
  const s=setup(t,{cold:false}),f=fixture();
  assert.equal((await autonomousCycle(s,tnt)).state,"delivery-disabled");
  assert.equal((await run(s,f)).state,"no-qualified-prospects");
  assert.equal(f.calls(),0);
});
test("Gmail adapter uses fixed hosts, OAuth refresh, proper MIME/thread and sent reconciliation",async t=>{
  const recorded=[], mid="<nexus-fixture@example.test>";
  const rawMessage={id:"m1",threadId:"th1",internalDate:String(Date.now()),labelIds:["SENT"],
    payload:{headers:[{name:"From",value:"sales@example.test"},{name:"Message-ID",value:mid}],
      mimeType:"text/plain",body:{data:Buffer.from("Fixture").toString("base64url")}}};
  const response=body=>new Response(JSON.stringify(body));
  const adapter=new GmailAcquisitionAdapter({clientId:"fixture",refreshToken:"fixture"},async(url,init)=>{
    recorded.push({url:String(url),init});
    if (String(url)==="https://oauth2.googleapis.com/token") return response({access_token:"fixture-access",expires_in:3600});
    if (String(url).endsWith("/profile")) return response({emailAddress:"sales@example.test"});
    if (String(url).endsWith("/messages/send")) return response({id:"m1",threadId:"th1"});
    if (String(url).includes("/messages?")) return response({messages:[{id:"m1",threadId:"th1"}]});
    if (String(url).includes("/messages/m1")) return response(rawMessage);
    throw Error("Unexpected fixture request");
  });
  assert.equal(await adapter.profile(),"sales@example.test");
  const receipt=await adapter.send({from:"sales@example.test",to:"info@example.test",subject:"Service",body:"Fixture",messageId:mid,
    threadId:"th1",inReplyTo:"<prior@example.test>"});
  assert.deepEqual(receipt,{id:"m1",threadId:"th1"});
  const request=JSON.parse(recorded.find(x=>x.url.endsWith("/messages/send")).init.body);
  assert.equal(request.threadId,"th1");
  const decoded=Buffer.from(request.raw,"base64url").toString();
  assert.match(decoded,/In-Reply-To: <prior@example.test>/);
  assert.match(decoded,/Message-ID: <nexus-fixture@example.test>/);
  assert.deepEqual(await adapter.reconcile(mid),receipt);
  assert.equal(recorded.filter(r=>r.url.includes("oauth2")).length,1);
  assert.throws(()=>mimeMessage({from:"sales@example.test",to:"info@example.test",subject:"bad\r\nBcc: evil",body:"x",messageId:mid}));
});
test("ambiguous and automated reply classification does not auto-respond",()=>{
  assert.equal(classifyReply({body:"Yes, but not sure on price"}),"price");
  assert.equal(classifyReply({body:"Yes",autoSubmitted:"auto-replied"}),"other");
  assert.equal(classifyReply({body:"Not interested, thanks"}),"declined");
  assert.equal(classifyReply({body:"Yes!\n> unsubscribe to stop"}),"interested");
});
test("actual worker delegates a named research child, captures approved evidence, then completes autonomous send using fixture adapter",async t=>{
  const s=setup(t,{lead:false}), f=fixture();
  const fixtureData={
    adapter:f.adapter,
    discover:async()=>({state:"candidate-results",candidates:[{sourceUrl:"https://manager.example.test/contact",offer:"Vacation rental turnover"}]}),
    verify:async()=>({state:"verified",reads:1,records:[{name:"Fixture Manager",email:"info@manager.example.test",
      location:"Fixture County",segment:"hospitality",offer:"Vacation rental turnover",detail:"a portfolio of vacation rentals",
      sourceUrl:"https://manager.example.test/contact",businessContactConfirmed:true}]}),
  };
  const enqueue=dedupe=>s.command(tnt,{op:"job.create",agent:"client-acquisition",action:"summary",payload:{},dedupe},actor);
  enqueue("first");
  const root=await runOnce(s,"fixture-worker",{fixture:fixtureData});
  assert.equal(root.result.automation.state,"no-qualified-prospects");
  const delegated=root.result.automation.delegate;
  assert.equal(delegated.name,"Prospect Navigator");
  const child=await runOnce(s,"fixture-worker",{fixture:fixtureData});
  assert.equal(child.agent,delegated.id);
  assert.equal(child.result.discovery.verification.verifiedRecords,1);
  assert.equal(s.snapshot(tnt).agentGraph.edges.some(e=>e.source==="client-acquisition"&&e.target===delegated.id),true);
  assert.equal(f.calls(),0);
  enqueue("second");
  const result=await runOnce(s,"fixture-worker",{fixture:fixtureData});
  assert.equal(result.result.automation.state,"confirmed");
  assert.equal(f.calls(),1);
  const l=s.list(tnt,"lead")[0]; due(s,l); enqueue("third");
  assert.equal((await runOnce(s,"fixture-worker",{fixture:fixtureData})).result.automation.state,"confirmed");
  assert.equal(f.calls(),2);
});
test("concurrent acquisition cycles reserve a recipient at most once",async t=>{
  const s=setup(t),f=fixture();
  await Promise.allSettled([run(s,f),run(s,f)]);
  assert.equal(f.calls(),1);
  assert.equal(s.list(tnt,"acquisition-outbound").length,1);
});
test("campaign authorization revoked during inbox polling prevents sending",async t=>{
  const s=setup(t),f=fixture();
  f.adapter.fromContact=async()=>{
    s.command(tnt,{op:"acquisition.campaign.save",enabled:false},actor);
    return [];
  };
  await assert.rejects(run(s,f),/authority changed/);
  assert.equal(f.calls(),0);
  assert.equal(s.get(tnt,"schedule","client-acquisition").enabled,false);
});
