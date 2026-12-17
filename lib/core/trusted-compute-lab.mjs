import { createServer } from "node:http";
import os from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);
const MAX_BODY=16384;
const MODEL=/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,119}$/;
const TOKEN=/^[0-9a-f-]{36}\.[0-9a-f]{64}$/;
const mib=n=>Math.max(0,Math.floor(n/1048576));
async function readJSON(stream,limit){
  let size=0;const chunks=[];
  for await(const chunk of stream){
    size+=chunk.length??chunk.byteLength;
    if(size>limit)throw Error("Body too large");
    chunks.push(Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
// The lab listener has no remote bind option and no public tunnel. It only
// accepts the authenticated heartbeat, not jobs or administrative requests.
export function createHeartbeatLab(manager){
  const server=createServer({requestTimeout:5000,headersTimeout:5000,maxHeaderSize:8192},async(req,res)=>{
    const send=(status,body)=>{
      res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store","Connection":"close"});
      res.end(JSON.stringify(body));
    };
    if(req.method!=="POST"||req.url!=="/v1/nodes/heartbeat"){send(404,{error:"Not found"});return;}
    const auth=typeof req.headers.authorization==="string"?req.headers.authorization:"";
    if(!auth.startsWith("Bearer ")||!TOKEN.test(auth.slice(7))){send(401,{error:"Node authorization denied"});return;}
    if(req.headers["content-type"]!=="application/json"||
       !/^[0-9]+$/.test(req.headers["content-length"]??"")||
       Number(req.headers["content-length"])>MAX_BODY){send(400,{error:"Invalid report"});return;}
    try{const report=await readJSON(req,MAX_BODY);send(200,manager.heartbeat(auth.slice(7),report));}
    catch{if(!res.headersSent)send(403,{error:"Report rejected"});}
  });
  server.maxConnections=16;
  return Object.freeze({
    async listen(port=0){
      if(!Number.isInteger(port)||port<0||port>65535)throw Error("Invalid loopback port");
      await new Promise((resolve,reject)=>{
        const fail=e=>reject(e);
        server.once("error",fail);
        server.listen(port,"127.0.0.1",()=>{server.off("error",fail);resolve();});
      });
      return server.address().port;
    },
    close:()=>new Promise(resolve=>server.close(()=>resolve())),
    address:()=>server.address(),
  });
}
// Read local hardware and local Ollama catalog only. No downloads, no calls
// to arbitrary addresses, no serial IDs, no hostname/MAC/IP report.
export async function discoverLocalCapacity({execute=exec,transport=fetch,system=os}={}){
  let gpus=[],models=[];
  try{
    const {stdout}=await execute("nvidia-smi",["--query-gpu=memory.total,memory.free","--format=csv,noheader,nounits"],
      {timeout:2000,maxBuffer:32768,windowsHide:true});
    gpus=String(stdout).trim().split(/\r?\n/).slice(0,16).flatMap(line=>{
      const m=/^\s*(\d+)\s*,\s*(\d+)\s*$/.exec(line);
      if(!m)return [];
      const totalMiB=Number(m[1]),freeMiB=Number(m[2]);
      return Number.isSafeInteger(totalMiB)&&totalMiB>0&&totalMiB<=2097152&&Number.isSafeInteger(freeMiB)&&freeMiB<=totalMiB?[{totalMiB,freeMiB}]:[];
    });
  }catch{/* Optional vendor utility absent or failed: report no verified GPU inventory. */}
  try{
    const res=await transport("http://127.0.0.1:11434/api/tags",{redirect:"error",signal:AbortSignal.timeout(2000),headers:{accept:"application/json"}});
    if(res.ok&&res.body){
      const data=await readJSON(res.body,262144);
      if(Array.isArray(data.models))
        models=[...new Set(data.models.map(m=>m?.name).filter(m=>typeof m==="string"&&MODEL.test(m)))].slice(0,32);
    }
  }catch{/* No local model catalog: do not claim any installed model. */}
  const totalMiB=Math.min(16777216,mib(system.totalmem())),freeMiB=Math.min(totalMiB,mib(system.freemem()));
  return {version:1,cpuThreads:Math.max(1,Math.min(4096,system.availableParallelism())),ram:{totalMiB,freeMiB},gpus,models};
}
export async function reportToLab({port,token,report,confirmedOwnerConsent},transport=fetch){
  if(confirmedOwnerConsent!==true||!TOKEN.test(token??"")||!Number.isInteger(port)||port<1||port>65535)
    throw Error("Owner confirmation, valid token and local port required");
  const body=JSON.stringify(report);
  if(Buffer.byteLength(body)>MAX_BODY)throw Error("Invalid report");
  const res=await transport("http://127.0.0.1:"+port+"/v1/nodes/heartbeat",{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),
    headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body,
  });
  if(!res.ok)throw Error("Local heartbeat rejected");
  const result=await readJSON(res.body,4096);
  if(result?.accepted!==true)throw Error("Invalid heartbeat response");
  return {accepted:true,expiresInMs:result.expiresInMs};
}
