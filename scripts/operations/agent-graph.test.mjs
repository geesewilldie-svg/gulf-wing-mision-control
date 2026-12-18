import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync,readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";
import { Operations } from "../../lib/operations/store.mjs";
import { createSubagent,pauseSubagent,retireSubagent } from "../../lib/operations/subagents.mjs";
import { portfolioAgentGraph } from "../../lib/operations/agent-graph.mjs";
import { createWallpaperProject,exportWallpaperGraph } from "../../lib/operations/wallpaper-export.mjs";
import { normalizeGraph,networkLayout,drawNetwork } from "../../public/neural-agent-network.mjs";
import { saveSecret } from "../../lib/operations/vault.mjs";
const tenant="gulf-wing-cohosting",actor="fixture-controller";
process.env.NEXUS_OPERATIONS_ENV="test";
function setup(t){const s=new Operations(mkdtempSync(path.join(tmpdir(),"nexus-graph-")));t.after(()=>s.close());return s;}
const add=(s,company,parentId,taskKey,name)=>s.tx(()=>createSubagent(s,company,{parentId,taskKey,name},actor));
const node=(graph,t,id)=>graph.nodes.find(n=>n.id==="ops:"+t+":"+id);
test("all companies, agents, nested self-named children and parent edges share one registry",t=>{
  const s=setup(t),other="fixture-company";
  s.tx(()=>s.createTenant(other,"Fixture Company",actor));
  const a=add(s,tenant,"client-acquisition","finder","Beacon Scout"),b=add(s,tenant,a.id,"reply","Harbor Liaison"),c=add(s,other,"client-acquisition","finder","Beacon Scout");
  const g=normalizeGraph(portfolioAgentGraph(s));
  assert.equal(g.nodes.filter(n=>n.label==="Beacon Scout").length,2);
  assert.notEqual(node(g,tenant,a.id).id,node(g,other,c.id).id);
  assert.equal(node(g,tenant,b.id).label,"Harbor Liaison");
  assert.ok(g.edges.some(e=>e.source===node(g,tenant,a.id).id&&e.target===node(g,tenant,b.id).id&&e.type==="delegates"));
  for(const company of s.tenants())for(const agent of s.snapshot(company.id).agents)assert.ok(node(g,company.id,agent.id),agent.name);
  assert.equal(g.nodes.filter(n=>n.group==="planned").length,2);
  assert.ok(!g.nodes.some(n=>n.id==="facebook:content"));
  assert.ok(!g.nodes.some(n=>n.id==="facebook:recruitment"));
  assert.equal(g.nodes.filter(n=>n.group==="legacy").length,7);
  assert.equal(new Set(g.nodes.map(n=>n.id)).size,g.nodes.length);
});
test("status derives from real registry and inherited parent pauses, not decorative sparks",t=>{
  const s=setup(t),a=add(s,tenant,"director","a","A"),b=add(s,tenant,a.id,"b","B");
  assert.equal(node(portfolioAgentGraph(s),tenant,b.id).status,"registered");
  s.tx(()=>pauseSubagent(s,tenant,{id:a.id,paused:true},actor));
  assert.equal(node(portfolioAgentGraph(s),tenant,b.id).status,"paused");
  s.tx(()=>retireSubagent(s,tenant,{id:a.id},actor));
  assert.equal(node(portfolioAgentGraph(s),tenant,b.id).status,"retired");
  assert.equal(portfolioAgentGraph(s).workerOnline,false);
});
test("Core, Galaxy and Graph position every node on desktop and mobile",t=>{
  const s=setup(t),a=add(s,tenant,"director","a","A");add(s,tenant,a.id,"b","B");
  const graph=normalizeGraph(portfolioAgentGraph(s));
  for(const mode of ["Core","Galaxy","Graph"])for(const [w,h] of [[1920,1080],[390,270]]){
    const p=networkLayout(graph,mode,w,h);assert.equal(Object.keys(p).length,graph.nodes.length);
    for(const n of graph.nodes){assert.ok(Number.isFinite(p[n.id].x)&&Number.isFinite(p[n.id].y));assert.ok(p[n.id].x>=0&&p[n.id].x<=w&&p[n.id].y>=0&&p[n.id].y<=h);}
    for(const e of graph.edges){assert.ok(p[e.source]);assert.ok(p[e.target]);}
  }
});
test("wallpaper project and atomic refresh use the same sanitized graph, no CRM or credential data",t=>{
  const s=setup(t),target=mkdtempSync(path.join(tmpdir(),"nexus-wallpaper-"));
  saveSecret(s,tenant,"private-fixture","SECRET-TOKEN-NEVER-DISPLAY");
  const first=createWallpaperProject(s,target);
  const script=()=>readFileSync(path.join(target,"agent-graph.js"),"utf8");
  function payload(){const window={};vm.runInNewContext(script(),{window});return normalizeGraph(window.NEXUS_AGENT_GRAPH);}
  assert.equal(payload().nodes.length,first.nodes);
  const a=add(s,tenant,"director","new","Newly Named Agent");
  const refreshed=exportWallpaperGraph(s,target,Date.now()+1000);
  assert.equal(refreshed.nodes,first.nodes+1);assert.equal(node(payload(),tenant,a.id).label,"Newly Named Agent");
  assert.doesNotMatch(script(),/SECRET-TOKEN|credential|mailbox|leadId/);
  assert.equal(JSON.parse(readFileSync(path.join(target,"LivelyInfo.json"),"utf8")).FileName,"index.html");
  assert.doesNotMatch(readFileSync(path.join(target,"neural-renderer.js"),"utf8"),/^export /m);
  assert.throws(()=>exportWallpaperGraph(s,"relative"),/absolute/);
});

test("built specialists appear before any work, then dedupe into actual delegate nodes",t=>{
  const s=setup(t);
  let graph=normalizeGraph(portfolioAgentGraph(s));
  const available=graph.nodes.filter(n=>n.group==="specialist");
  assert.equal(available.length,31);
  assert.equal(s.list(tenant,"agent").filter(n=>n.parentId).length,0);
  assert.equal(s.db.prepare("SELECT count(*) AS n FROM jobs").get().n,0);
  const root="ops:"+tenant+":content-marketing",key="available:"+tenant+":content-marketing:copy";
  assert.equal(graph.nodes.find(n=>n.id===key).label,"Campaign Copy Strategist");
  assert.ok(graph.edges.some(e=>e.source===root&&e.target===key&&e.type==="available"));
  const made=add(s,tenant,"content-marketing","copy","Campaign Copy Strategist");
  graph=normalizeGraph(portfolioAgentGraph(s));
  assert.ok(!graph.nodes.some(n=>n.id===key));assert.equal(node(graph,tenant,made.id).group,"subagent");
  assert.equal(graph.nodes.filter(n=>n.label==="Campaign Copy Strategist").length,1);
  assert.ok(graph.edges.some(e=>e.source===root&&e.target===node(graph,tenant,made.id).id&&e.type==="delegates"));
  s.command(tenant,{op:"agent.save",id:"content-marketing",mode:"supervised",paused:true},actor);
  graph=normalizeGraph(portfolioAgentGraph(s));
  assert.equal(graph.nodes.find(n=>n.id==="available:"+tenant+":content-marketing:language").status,"paused");
});
test("neural axon lightning is animated in every view and absent when paused",t=>{
  const s=setup(t),graph=normalizeGraph(portfolioAgentGraph(s));
  function render(mode,animate,time){
    const calls=[];const gradient={addColorStop(){}};
    const ctx=new Proxy({createRadialGradient:()=>gradient,measureText:x=>({width:x.length*6})},{get(obj,key){
      if(key in obj)return obj[key];
      return (...args)=>calls.push([key,...args]);
    },set(obj,key,val){obj[key]=val;return true;}});
    const pos=drawNetwork(ctx,graph,mode,1200,720,time,"core",animate);
    assert.equal(Object.keys(pos).length,graph.nodes.length);
    return calls.filter(call=>call[0]==="lineTo");
  }
  for(const mode of ["Core","Galaxy","Graph"]){
    assert.equal(render(mode,false,.5).length,0);
    const first=render(mode,true,.5),next=render(mode,true,1.7);
    assert.ok(first.length>10);assert.notDeepEqual(first,next);
  }
});
