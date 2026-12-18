import os from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { MODEL,boundedJSON as readJSON } from "./private-grid-protocol.mjs";
const exec=promisify(execFile);
const mib=n=>Math.max(0,Math.floor(n/1048576));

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
// Separate read-only loaded-model inspection; never load or pull a model.
export async function discoverLoadedLocalModels(transport=fetch){
  try{
    const res=await transport("http://127.0.0.1:11434/api/ps",{redirect:"error",signal:AbortSignal.timeout(2000),headers:{accept:"application/json"}});
    if(!res.ok||!res.body)return {reachable:false,models:[]};
    const data=await readJSON(res.body,262144);
    if(!Array.isArray(data.models))return {reachable:false,models:[]};
    return {reachable:true,models:[...new Set(data.models.map(m=>m?.name??m?.model).filter(m=>typeof m==="string"&&MODEL.test(m)))].slice(0,32)};
  }catch{return {reachable:false,models:[]};}
}
