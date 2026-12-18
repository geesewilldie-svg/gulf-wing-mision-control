import { test,expect } from "@playwright/test";
import { mkdtemp,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { proposeQuantumStrategies } from "../lib/server/quantum-reasoning";
import { withOperations } from "../lib/server/agent-operations";
import { currentPlanningPolicy,setPolicy } from "../lib/server/foundation/store";
import { withLocalInference } from "../lib/server/agent-router";

const tenant="gulf-wing-cohosting";
const input={op:"quantum.propose",tenant,objective:"crew-scheduling",goal:"Compare existing crew workflows",
  scoreMeasure:"quality",resourceUnit:"crew-hours",target:70,resourceLimit:4,riskAversion:0.4};
const content=JSON.stringify({candidates:[
  {key:"stable",summary:"Use an existing checklist and crew",costUsd:0,resources:2,scenarios:[{probability:1,score:78}]},
  {key:"flexible",summary:"Alternate assignment order",costUsd:0,resources:3,scenarios:[{probability:0.5,score:40},{probability:0.5,score:100}]}
]});
async function isolated(f:()=>Promise<void>){
  const root=await mkdtemp(path.join(tmpdir(),"nexus-quantum-reasoning-"));
  const previous=process.env.GW_SYNC_DATA_DIR,model=process.env.GW_NEXUS_MODEL,original=globalThis.fetch;
  process.env.GW_SYNC_DATA_DIR=root;process.env.GW_NEXUS_MODEL="fixture-quantum-model";
  try{await f();}finally{
    globalThis.fetch=original;
    if(previous===undefined)delete process.env.GW_SYNC_DATA_DIR;else process.env.GW_SYNC_DATA_DIR=previous;
    if(model===undefined)delete process.env.GW_NEXUS_MODEL;else process.env.GW_NEXUS_MODEL=model;
    await rm(root,{recursive:true,force:true});
  }
}
const count=()=>withOperations(s=>s.snapshot(tenant).quantumIntelligence.proposalCount);
const stop=()=>new AbortController().signal;
test("Quantum uses actual local agent router, completion gate and no external fallback",async()=>isolated(async()=>{
  const requests:any[]=[];
  let mode="complete";
  globalThis.fetch=async(url,init)=>{
    expect(String(url)).toBe("http://127.0.0.1:11434/api/chat");
    const payload=JSON.parse(String(init?.body));requests.push(payload);
    expect(payload.options.num_predict).toBe(768);expect(payload.options.num_ctx).toBe(4096);
    expect(payload.model).toBe("fixture-quantum-model");
    expect(payload.messages).toHaveLength(2);
    expect(payload.messages[0].content).toContain("controller review");
    expect(payload.messages[0].content).toContain("Nexus is a real");
    expect(JSON.parse(payload.messages[1].content).goal).toBe(input.goal);
    if(mode==="unavailable")throw Error("Synthetic local provider error");
    return Response.json({model:"fixture-quantum-model",done:true,done_reason:mode==="incomplete"?"length":"stop",
      message:{content:mode==="malformed"?"invalid model output":content}});
  };
  const proposal=await proposeQuantumStrategies(tenant,input,stop());
  expect(proposal.status).toBe("awaiting-review");expect(proposal.model.requestedModel).toBe("fixture-quantum-model");
  expect(proposal.model.reportedModel).toBe("fixture-quantum-model");
  expect(count()).toBe(1);
  expect(withOperations(s=>s.snapshot(tenant).quantumIntelligence.runCount)).toBe(0);
  for(const [m,message] of [["incomplete","incomplete"],["malformed","malformed"],["unavailable","No cloud fallback"]] as const){
    mode=m;await expect(proposeQuantumStrategies(tenant,input,stop())).rejects.toThrow(message);
    expect(count()).toBe(1);
  }
  expect(requests).toHaveLength(4);
  mode="complete";
  await withLocalInference(async()=>{
    await expect(proposeQuantumStrategies(tenant,input,stop())).rejects.toThrow(/busy/);
  });
  expect(requests).toHaveLength(4);
}));
test("policy, cancellation and invalid payload prevent dispatch or late draft acceptance",async()=>isolated(async()=>{
  let calls=0,change="";
  const controller=new AbortController();
  globalThis.fetch=async(url)=>{
    expect(String(url)).toBe("http://127.0.0.1:11434/api/chat");calls++;
    if(change==="owner"){
      setPolicy({revision:currentPlanningPolicy().revision,enabled:false});
      setPolicy({revision:currentPlanningPolicy().revision,enabled:true});
    }
    if(change==="company")withOperations(s=>{
      s.command(tenant,{op:"pause",global:true,paused:true},"fixture-controller");
      s.command(tenant,{op:"pause",global:true,paused:false},"fixture-controller");
    });
    if(change==="abort")controller.abort();
    return Response.json({done:true,done_reason:"stop",message:{content}});
  };
  await expect(proposeQuantumStrategies(tenant,{...input,provider:"openai"},stop())).rejects.toThrow();
  setPolicy({revision:currentPlanningPolicy().revision,enabled:false});
  await expect(proposeQuantumStrategies(tenant,input,stop())).rejects.toThrow(/paused/);
  setPolicy({revision:currentPlanningPolicy().revision,enabled:true});
  withOperations(s=>s.command(tenant,{op:"pause",paused:true},"fixture-controller"));
  await expect(proposeQuantumStrategies(tenant,input,stop())).rejects.toThrow(/paused/);
  withOperations(s=>s.command(tenant,{op:"pause",paused:false},"fixture-controller"));
  expect(calls).toBe(0);
  for(const c of ["owner","company","abort"]){
    change=c;
    await expect(proposeQuantumStrategies(tenant,input,c==="abort"?controller.signal:stop())).rejects.toThrow();
    expect(count()).toBe(0);
  }
  expect(calls).toBe(3);
}));
