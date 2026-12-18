import { createServer, request, Agent } from "node:https";
import { checkServerIdentity } from "node:tls";
import { X509Certificate } from "node:crypto";
import { isIPv4 } from "node:net";
import { PRIVATE_CASE, PRIVATE_LEASE_MS, TOY_PIPELINE_CASE, TOY_PIPELINE_LEASE_MS,TOY_PIPELINE_RAM_FLOOR } from "./trusted-compute.mjs";
import { discoverLocalCapacity } from "./trusted-compute-lab.mjs";

const LIMIT=16384,MODEL=/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,119}$/;
const TOKEN=/^[0-9a-f-]{36}\.[0-9a-f]{64}$/;
const ID=/^[0-9a-f-]{36}$/;
const CASE_PROMPT="What is 7 multiplied by 8? Return only the integer answer.";
const paths=Object.freeze({heartbeat:"/v1/nodes/heartbeat",claim:"/v1/nodes/claim-synthetic",finish:"/v1/nodes/finish-synthetic",
  claimStage:"/v1/nodes/claim-toy-stage",finishStage:"/v1/nodes/finish-toy-stage"});
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join("|")===[...keys].sort().join("|");
export function isPrivateGridAddress(host){
  if(typeof host!=="string"||!isIPv4(host))return false;
  const [a,b]=host.split(".").map(Number);
  return host==="127.0.0.1"||a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===100&&b>=64&&b<=127);
}
async function boundedJSON(stream,limit=LIMIT){
  let size=0;const chunks=[];
  for await(const chunk of stream){
    const b=Buffer.from(chunk);size+=b.length;if(size>limit)throw Error("Body too large");chunks.push(b);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
// Encrypted listener: loopback by default. Explicit private-interface binding
// is a separate operator action; never bind wildcard or public interfaces.
export function createPrivateWorkerServer(manager,{key,cert}){
  const server=createServer({key,cert,minVersion:"TLSv1.2",requestTimeout:5000,headersTimeout:5000,
    handshakeTimeout:5000,maxHeaderSize:8192},async(req,res)=>{
    const send=(code,data)=>{
      if(res.destroyed)return;
      res.writeHead(code,{"Content-Type":"application/json","Cache-Control":"no-store","Connection":"close"});
      res.end(JSON.stringify(data));
    };
    const route=Object.keys(paths).find(k=>paths[k]===req.url);
    if(req.method!=="POST"||!route){send(404,{error:"Not found"});return;}
    const auth=req.headers.authorization;
    if(typeof auth!=="string"||!auth.startsWith("Bearer ")||!TOKEN.test(auth.slice(7))){send(401,{error:"Node authorization denied"});return;}
    if(req.headers["content-type"]!=="application/json"||!/^\d+$/.test(req.headers["content-length"]??"")||
      Number(req.headers["content-length"])>LIMIT){send(400,{error:"Invalid request"});return;}
    try{
      const body=await boundedJSON(req),token=auth.slice(7);
      const result=route==="heartbeat"?manager.heartbeat(token,body):route==="claim"?manager.claimSynthetic(token,body):
        route==="finish"?manager.finishSynthetic(token,body):route==="claimStage"?manager.claimToyStage(token,body):manager.finishToyStage(token,body);
      send(200,result);
    }catch{if(!res.headersSent)send(403,{error:"Request rejected"});}
  });
  server.maxConnections=16;server.setTimeout(8000,socket=>socket.destroy());
  return Object.freeze({
    async listen({host="127.0.0.1",port=0,confirmedPrivateBind=false}={}){
      if(!isPrivateGridAddress(host)||!Number.isInteger(port)||port<0||port>65535||
         (host!=="127.0.0.1"&&confirmedPrivateBind!==true))throw Error("Explicit private-interface bind required");
      await new Promise((resolve,reject)=>{
        const fail=e=>reject(e);server.once("error",fail);
        server.listen(port,host,()=>{server.off("error",fail);resolve();});
      });
      return server.address().port;
    },
    address:()=>server.address(),
    close:()=>new Promise(resolve=>server.close(()=>resolve())),
  });
}
// Trust exactly the operator-supplied server certificate, validate its IP SAN
// and fingerprint before sending the bearer credential, and never redirect.
export function createPrivateWorkerClient({host,port,cert,token,confirmedOwnerConsent}){
  if(confirmedOwnerConsent!==true||!isPrivateGridAddress(host)||!Number.isInteger(port)||port<1||port>65535||
     typeof token!=="string"||!TOKEN.test(token))throw Error("Private address, owner confirmation and node credential required");
  const pem=String(cert??"");
  if((pem.match(/-----BEGIN CERTIFICATE-----/g)??[]).length!==1)throw Error("Exactly one trusted server certificate required");
  const pin=new X509Certificate(pem).fingerprint256;
  async function call(operation,data){
    const body=JSON.stringify(data);
    if(Buffer.byteLength(body)>LIMIT)throw Error("Request too large");
    const agent=new Agent({keepAlive:false,ca:pem,minVersion:"TLSv1.2",rejectUnauthorized:true,
      checkServerIdentity:(name,peer)=>{
        const identity=checkServerIdentity(name,peer);
        return identity??(peer.fingerprint256===pin?undefined:Error("Server certificate pin mismatch"));
      }});
    try{
      return await new Promise((resolve,reject)=>{
        const req=request({hostname:host,port,path:paths[operation],method:"POST",agent,
          signal:AbortSignal.timeout(8000),headers:{"Content-Type":"application/json","Content-Length":Buffer.byteLength(body),
          Authorization:"Bearer "+token}},async res=>{
          try{
            if(res.statusCode!==200){res.resume();throw Error("Private worker request rejected");}
            resolve(await boundedJSON(res));
          }catch{reject(Error("Private worker response rejected"));}
        });
        req.on("error",()=>reject(Error("Private encrypted connection failed")));
        req.end(body);
      });
    }finally{agent.destroy();}
  }
  return Object.freeze({heartbeat:report=>call("heartbeat",report),claim:approvedModel=>call("claim",{approvedModel}),
    finish:(jobId,outcome)=>call("finish",{jobId,outcome}),claimStage:approvedStage=>call("claimStage",{approvedStage}),
    finishStage:(pipelineId,stage,outcome,values)=>call("finishStage",{pipelineId,stage,outcome,values})});
}
// One fixed local Ollama workload only. No prompt or model selection supplied
// by the coordinator can override the owner's approved model. Check loaded
// status before inference; never pull a model or call an external provider.
export async function executeFixedSynthetic(job,{approvedModel,discover=discoverLocalCapacity,transport=fetch}){
  if(typeof approvedModel!=="string"||!MODEL.test(approvedModel)||
    !exact(job,["jobId","caseId","model","minFreeGpuMiB","minFreeRamMiB","leaseMs"])||
    typeof job.jobId!=="string"||!ID.test(job.jobId)||job.caseId!==PRIVATE_CASE||
    job.model!==approvedModel||job.leaseMs!==PRIVATE_LEASE_MS||
    !Number.isSafeInteger(job.minFreeGpuMiB)||job.minFreeGpuMiB<0||
    !Number.isSafeInteger(job.minFreeRamMiB)||job.minFreeRamMiB<2048)return "refused";
  try{
    const now=await discover(),largest=Math.max(0,...now.gpus.map(g=>g.freeMiB));
    if(!now.models.includes(approvedModel)||now.ram.freeMiB<job.minFreeRamMiB||largest<job.minFreeGpuMiB)return "refused";
    const loaded=await transport("http://127.0.0.1:11434/api/ps",{redirect:"error",signal:AbortSignal.timeout(2000)});
    if(!loaded.ok||!loaded.body)return "refused";
    const state=await boundedJSON(loaded.body,262144);
    if(!Array.isArray(state.models)||!state.models.some(m=>(m.name??m.model)===approvedModel))return "refused";
    const result=await transport("http://127.0.0.1:11434/api/generate",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(20000),headers:{"Content-Type":"application/json"},
      body:JSON.stringify({model:approvedModel,prompt:CASE_PROMPT,stream:false,options:{temperature:0,num_predict:16}}),
    });
    if(!result.ok||!result.body)return "fail";
    const answer=await boundedJSON(result.body,16384);
    return answer.done===true&&typeof answer.response==="string"&&answer.response.trim()==="56"?"pass":"fail";
  }catch{return "fail";}
}
export async function runPrivateWorkerOnce({client,approvedModel,confirmedOwnerConsent,discover=discoverLocalCapacity,transport=fetch}){
  if(confirmedOwnerConsent!==true||typeof approvedModel!=="string"||!MODEL.test(approvedModel))throw Error("Explicit worker model consent required");
  const report=await discover();
  const ack=await client.heartbeat(report);
  if(ack?.accepted!==true)throw Error("Heartbeat not accepted");
  const result=await client.claim(approvedModel);
  if(result?.job===null)return {status:"no-job"};
  if(!result?.job||typeof result.job.jobId!=="string"||!ID.test(result.job.jobId))throw Error("Invalid lease");
  const outcome=await executeFixedSynthetic(result.job,{approvedModel,discover,transport});
  const receipt=await client.finish(result.job.jobId,outcome);
  if(receipt?.accepted!==true||receipt.outcome!==outcome)throw Error("Outcome not accepted");
  return {status:outcome,additionalProviderCostUSD:0};
}
// No Ollama call or GPU load. This is an actual tiny CPU forward-pass stage;
// the coordinator only transmits one fixed vector and receives a fixed vector.
export async function executeToyPipelineStage(job,{approvedStage,discover=discoverLocalCapacity}){
  const expected=approvedStage==="A"?[2,-1,3]:[4,3,0];
  if(!["A","B"].includes(approvedStage)||!exact(job,["pipelineId","caseId","stage","input","minFreeRamMiB","leaseMs"])||
    typeof job.pipelineId!=="string"||!ID.test(job.pipelineId)||job.caseId!==TOY_PIPELINE_CASE||job.stage!==approvedStage||
    job.minFreeRamMiB!==TOY_PIPELINE_RAM_FLOOR||!Number.isSafeInteger(job.leaseMs)||job.leaseMs<1||job.leaseMs>TOY_PIPELINE_LEASE_MS||
    !Array.isArray(job.input)||job.input.length!==3||!job.input.every((v,i)=>v===expected[i]))return {outcome:"refused",values:null};
  try{
    const now=await discover();
    if(!Number.isSafeInteger(now?.ram?.freeMiB)||now.ram.freeMiB<TOY_PIPELINE_RAM_FLOOR)return {outcome:"refused",values:null};
    const values=approvedStage==="A"?(await import("./toy-pipeline-stage-a.mjs")).computeStageA(job.input):
      (await import("./toy-pipeline-stage-b.mjs")).computeStageB(job.input);
    return {outcome:"completed",values};
  }catch{return {outcome:"refused",values:null};}
}
export async function runToyPipelineWorkerOnce({client,approvedStage,confirmedOwnerConsent,discover=discoverLocalCapacity}){
  if(confirmedOwnerConsent!==true||!["A","B"].includes(approvedStage))throw Error("Explicit owner-approved toy stage required");
  const report=await discover();
  if((await client.heartbeat(report))?.accepted!==true)throw Error("Heartbeat not accepted");
  const response=await client.claimStage(approvedStage);
  if(response?.job===null)return {status:"no-job"};
  const j=response?.job;
  if(!j||typeof j.pipelineId!=="string"||!ID.test(j.pipelineId))throw Error("Invalid toy stage lease");
  const result=await executeToyPipelineStage(j,{approvedStage,discover});
  const receipt=await client.finishStage(j.pipelineId,approvedStage,result.outcome,result.values);
  if(receipt?.accepted!==true||!["b-ready","pass","fail","refused"].includes(receipt.state))throw Error("Toy stage result rejected");
  return {status:receipt.state,stage:approvedStage,additionalProviderCostUSD:0};
}
