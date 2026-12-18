import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync,existsSync,writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { intelligenceManager,gridStatus,DAILY_LIMIT } from "../../lib/core/distributed-intelligence.mjs";
import { portfolioAgentGraph } from "../../lib/operations/agent-graph.mjs";
import { Operations } from "../../lib/operations/store.mjs";

const model="koboldcpp/Apertus-v1.5-8B";
const qwen="Qwen/Qwen3.8-Flash-Next";
const confirmation={confirmedPublic:true,purpose:"synthetic-test",audience:"adult"};
const request={...confirmation,test:"aperture"};
const env={NEXUS_HORDE_ENABLED:"1"};
const start=Date.UTC(2026,11,17,17);
function fixture(t,{environment="test",online=true,answer="323",label=model,finish="stop",failure=false}={}){
  const root=mkdtempSync(path.join(tmpdir(),"nexus-grid-"));let stop=false,at=start;
  const store={root,environment,globalStop:()=>stop};
  const calls=[];
  const transport=async(url,init)=>{
    calls.push({url,init});
    if(url.endsWith("/models"))
      return Response.json({data:[{id:model,x_horde:{workers:online?1:0,queued:1,worker:"DO-NOT-STORE"}},{id:qwen,x_horde:{workers:0}},{id:"UNKNOWN"}]});
    if(failure)throw Error("arbitrary private upstream detail");
    return Response.json({model:label,choices:[{message:{content:answer},finish_reason:finish}],x_horde:{queue_wait_seconds:1.25,kudos:3,worker:"DO-NOT-STORE"}});
  };
  const create=(options={})=>intelligenceManager(store,{env,transport,clock:()=>at,...options});
  return {store,calls,create,stop:()=>stop=true,advance:n=>at+=n};
}
test("catalog is fixed-host, anonymous, allowlisted, bounded and zero dollars",async t=>{
  const f=fixture(t),r=await f.create().discover(confirmation);
  assert.equal(r.additionalCostUSD,0);assert.deepEqual(r.models.map(x=>x.model),[model,qwen]);
  assert.equal(f.calls[0].url,"https://oai.aihorde.net/v1/models");
  assert.equal(f.calls[0].init.redirect,"error");assert.ok(f.calls[0].init.signal);
  assert.equal(f.calls[0].init.headers.Authorization,undefined);
  assert.doesNotMatch(JSON.stringify(r),/DO-NOT-STORE|UNKNOWN/);
});
test("unconfirmed, private, child, arbitrary prompt, unknown test and production are rejected before network",async t=>{
  const f=fixture(t),m=f.create();
  for(const bad of [{...request,confirmedPublic:false},{...request,audience:"child"},{...request,prompt:"private"},{...request,history:[]},{...request,test:"unknown"},{...request,purpose:"private"}])
    await assert.rejects(m.smoke(bad));
  await assert.rejects(f.create({env:{}}).smoke(request));
  const p=fixture(t,{environment:"production"});await assert.rejects(p.create().smoke(request));
  f.stop();await assert.rejects(m.discover(confirmation));
  assert.equal(f.calls.length+p.calls.length,0);
});
test("one fixed generation, no raw output or worker IDs, durable verification and expiry",async t=>{
  const f=fixture(t),r=await f.create().smoke(request);
  assert.equal(r.status,"pass");assert.equal(r.additionalCostUSD,0);
  assert.equal(f.calls.length,2);
  const body=JSON.parse(f.calls[1].init.body);
  assert.equal(body.messages.length,1);assert.equal(body.messages[0].content,"Return only the integer result of 17 multiplied by 19.");
  assert.equal(body.max_tokens,32);assert.equal(body.stream,false);
  assert.doesNotMatch(JSON.stringify(r),/DO-NOT-STORE|323/);
  assert.equal(f.create().status().attemptsToday,1);
  assert.equal(f.create().status().verifiedRecently,true);
  f.advance(600001);assert.equal(f.create().status().verifiedRecently,false);
});
test("no available worker means no generation or consumed budget",async t=>{
  const f=fixture(t,{online:false});
  assert.equal((await f.create().smoke(request)).status,"unavailable");
  assert.equal(f.calls.length,1);assert.equal(f.create().status().attemptsToday,0);
});
test("daily budget persists across manager instances; resets next UTC day",async t=>{
  const f=fixture(t);
  for(let i=0;i<DAILY_LIMIT;i++)await f.create().smoke(request);
  await assert.rejects(f.create().smoke(request),/Daily anonymous generation limit/);
  assert.equal(f.calls.filter(c=>c.init.method==="POST").length,DAILY_LIMIT);
  f.advance(86400000);await f.create().smoke(request);assert.equal(f.create().status().attemptsToday,1);
});
test("provider failure counted, no automatic retry or fallback; incorrect answer and truncated answer do not verify",async t=>{
  const f=fixture(t,{failure:true});await assert.rejects(f.create().smoke(request),/attempt counted/);
  assert.equal(f.calls.length,2);assert.equal(f.create().status().last.state,"failed");
  assert.equal(f.create().status().attemptsToday,1);
  for(const options of [{answer:"bad"},{finish:"length"}]){
    const other=fixture(t,options);assert.equal((await other.create().smoke(request)).status,"incorrect");
    assert.equal(other.create().status().verifiedRecently,false);
  }
});
test("mismatched model label fails closed without storing raw result",async t=>{
  const f=fixture(t,{label:"not-the-model"});
  await assert.rejects(f.create().smoke(request),/generation failed/);
  assert.equal(f.create().status().last.state,"failed");assert.equal(f.calls.length,2);
});
test("emergency stop changed during discovery prevents any POST",async t=>{
  const f=fixture(t);
  const m=f.create({transport:async()=>{f.stop();return Response.json({data:[{id:model,x_horde:{workers:1}}]});}});
  await assert.rejects(m.smoke(request),/disabled, stopped/);
  assert.equal(m.status().attemptsToday,0);
});
test("concurrent generation is rejected while one reservation is pending",async t=>{
  const f=fixture(t);let entered,release;
  const gate=new Promise(r=>entered=r),waiting=new Promise(r=>release=r);
  const first=f.create({transport:async(url)=>{if(url.endsWith("/models"))return Response.json({data:[{id:model,x_horde:{workers:1}}]});entered();await waiting;return Response.json({model,choices:[{message:{content:"323"},finish_reason:"stop"}]});}});
  const active=first.smoke(request);await gate;
  try{await assert.rejects(f.create().smoke(request),/pending/);}finally{release();}
  await active;assert.equal(first.status().attemptsToday,1);
});
test("oversized catalog response and corrupted state fail closed",async t=>{
  const f=fixture(t);
  await assert.rejects(f.create({transport:async()=>new Response("x".repeat(1000001))}).discover(confirmation),/catalog request failed/);
  writeFileSync(path.join(f.store.root,"core-intelligence.sqlite"),"not sqlite");
  assert.equal(f.create().status().stateAvailable,false);
  await assert.rejects(f.create().smoke(request));
  assert.equal(f.calls.filter(c=>c.init.method==="POST").length,0);
});
test("graph and local status use existing Operations root; status reads never create provider state",t=>{
  const previous=process.env.NEXUS_OPERATIONS_ENV;process.env.NEXUS_OPERATIONS_ENV="test";
  const s=new Operations(mkdtempSync(path.join(tmpdir(),"nexus-grid-ops-")));
  t.after(()=>{s.close();if(previous===undefined)delete process.env.NEXUS_OPERATIONS_ENV;else process.env.NEXUS_OPERATIONS_ENV=previous;});
  assert.equal(gridStatus(s,start,{}).enabled,false);
  assert.equal(existsSync(path.join(s.root,"core-intelligence.sqlite")),false);
  const graph=portfolioAgentGraph(s,start);
  assert.equal(graph.nodes.find(n=>n.id==="core:distributed-intelligence").status,"registered");
  assert.equal(graph.nodes.find(n=>n.id==="core:ai-horde").status,"paused");
  assert.ok(graph.edges.some(e=>e.source==="core:distributed-intelligence"&&e.target==="core:ai-horde"));
});
test("graph reflects real persisted recent evidence, disable flag and global emergency stop",async t=>{
  const previousEnvironment=process.env.NEXUS_OPERATIONS_ENV,previousEnabled=process.env.NEXUS_HORDE_ENABLED;
  process.env.NEXUS_OPERATIONS_ENV="test";process.env.NEXUS_HORDE_ENABLED="1";
  const s=new Operations(mkdtempSync(path.join(tmpdir(),"nexus-grid-ops-")));
  t.after(()=>{
    s.close();
    for(const [key,value] of [["NEXUS_OPERATIONS_ENV",previousEnvironment],["NEXUS_HORDE_ENABLED",previousEnabled]])
      if(value===undefined)delete process.env[key];else process.env[key]=value;
  });
  const m=intelligenceManager(s,{clock:()=>start,transport:async(url)=>{
    if(url.endsWith("/models"))return Response.json({data:[{id:model,x_horde:{workers:1}}]});
    return Response.json({model,choices:[{message:{content:"323"},finish_reason:"stop"}]});
  }});
  await m.smoke(request);
  const status=(at=start)=>portfolioAgentGraph(s,at).nodes.find(n=>n.id==="core:ai-horde").status;
  assert.equal(status(),"registered");
  assert.equal(status(start+600001),"paused");
  delete process.env.NEXUS_HORDE_ENABLED;assert.equal(status(),"paused");
  process.env.NEXUS_HORDE_ENABLED="1";
  s.db.prepare("UPDATE settings SET value='true' WHERE key='emergency'").run();
  assert.equal(status(),"paused");
  assert.equal(portfolioAgentGraph(s,start).nodes.find(n=>n.id==="core:distributed-intelligence").status,"paused");
});
