import { DatabaseSync } from "node:sqlite";
import { existsSync, lstatSync, chmodSync } from "node:fs";
import { randomBytes, randomUUID, createHash, timingSafeEqual } from "node:crypto";
import path from "node:path";

// Owner-authorized inventory only. This does not execute jobs, expose nodes to
// the internet, attest worker integrity, or pool memory across machines.
const FILE = "core-private-compute.sqlite";
export const HEARTBEAT_TTL_MS = 120000;
const MAX_NODES = 32;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOKEN = /^([0-9a-f-]{36})\.([0-9a-f]{64})$/;
const MODEL = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,119}$/;
const digest = x=>createHash("sha256").update(x).digest("hex");
const validEnvironment = s=>["test","staging"].includes(s.environment);
const enabled = (s,env)=>validEnvironment(s)&&env.NEXUS_TRUSTED_GRID_ENABLED==="1"&&!s.globalStop();
const hasExactKeys = (object,keys)=>object&&typeof object==="object"&&!Array.isArray(object)&&
  Object.keys(object).sort().join("|")===[...keys].sort().join("|");
const capacity = (v,max)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
function dbOpen(store,readonly=false){
  const target=path.join(store.root,FILE);
  if(existsSync(target)){
    const s=lstatSync(target);
    if(!s.isFile()||s.isSymbolicLink())throw Error("Invalid private grid state file");
  }else if(readonly)return null;
  const db=new DatabaseSync(target,{readOnly:readonly});
  try{
    db.exec("PRAGMA busy_timeout=5000;");
    if(!readonly){
      if(process.platform!=="win32")chmodSync(target,0o600);
      db.exec("CREATE TABLE IF NOT EXISTS nodes (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, enrolled_at INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN (0,1)), heartbeat_at INTEGER, report TEXT);");
    }
    return db;
  }catch(e){db.close();throw e;}
}
function requireEnabled(store,env){
  if(!enabled(store,env))throw Error("Private grid disabled, stopped, or not in test/staging");
}
function validateReport(r){
  if(!hasExactKeys(r,["version","cpuThreads","ram","gpus","models"])||r.version!==1||
     !capacity(r.cpuThreads,4096)||r.cpuThreads<1||
     !hasExactKeys(r.ram,["totalMiB","freeMiB"])||
     !capacity(r.ram.totalMiB,16777216)||!capacity(r.ram.freeMiB,r.ram.totalMiB)||
     !Array.isArray(r.gpus)||r.gpus.length>16||!Array.isArray(r.models)||r.models.length>32)
    throw Error("Invalid capacity report");
  for(const g of r.gpus)
    if(!hasExactKeys(g,["totalMiB","freeMiB"])||!capacity(g.totalMiB,2097152)||
       g.totalMiB===0||!capacity(g.freeMiB,g.totalMiB))throw Error("Invalid GPU report");
  if(r.models.some(m=>typeof m!=="string"||!MODEL.test(m))||new Set(r.models).size!==r.models.length)
    throw Error("Invalid model capability report");
  return {version:1,cpuThreads:r.cpuThreads,ram:{totalMiB:r.ram.totalMiB,freeMiB:r.ram.freeMiB},
    gpus:r.gpus.map(g=>({totalMiB:g.totalMiB,freeMiB:g.freeMiB})),models:[...r.models]};
}
function isRecent(at,heartbeat){return Number.isSafeInteger(heartbeat)&&at>=heartbeat&&at-heartbeat<HEARTBEAT_TTL_MS;}
function identify(token){
  const m=typeof token==="string"&&TOKEN.exec(token);
  if(!m||!ID.test(m[1]))throw Error("Node authorization denied");
  return {id:m[1],hash:digest(m[2])};
}
function tokenMatches(stored,hash){
  return typeof stored==="string"&&/^[0-9a-f]{64}$/.test(stored)&&timingSafeEqual(Buffer.from(stored,"hex"),Buffer.from(hash,"hex"));
}
function rows(store){
  const db=dbOpen(store,true);
  if(!db)return [];
  try{return db.prepare("SELECT id,heartbeat_at,report FROM nodes WHERE revoked=0").all();}
  finally{db.close();}
}
// Safe aggregate status for the global graph; never include tokens, model
// names, node IDs, network addresses, or host information.
export function privateGridStatus(store,at=Date.now(),env=process.env){
  const state={version:1,enabled:enabled(store,env),enrolled:0,recent:0,modelReporting:0,
    largestFreeGpuMiB:0,additionalProviderCostUSD:0,stateAvailable:true};
  try{
    const records=rows(store);state.enrolled=records.length;
    for(const row of records){
      if(!isRecent(at,row.heartbeat_at))continue;
      const r=validateReport(JSON.parse(row.report));
      state.recent++;if(r.models.length)state.modelReporting++;
      for(const g of r.gpus)state.largestFreeGpuMiB=Math.max(state.largestFreeGpuMiB,g.freeMiB);
    }
  }catch{state.enabled=false;state.stateAvailable=false;state.recent=0;state.modelReporting=0;state.largestFreeGpuMiB=0;}
  return state;
}
export function privateComputeManager(store,{env=process.env,clock=Date.now}={}){
  return Object.freeze({
    status:()=>privateGridStatus(store,clock(),env),
    enroll(request){
      requireEnabled(store,env);
      if(!hasExactKeys(request,["ownerConsent"])||request.ownerConsent!==true)
        throw Error("Explicit device-owner consent required for enrollment");
      const id=randomUUID(),secret=randomBytes(32).toString("hex"),db=dbOpen(store);
      try{
        db.exec("BEGIN IMMEDIATE");
        if(db.prepare("SELECT count(*) AS n FROM nodes WHERE revoked=0").get().n>=MAX_NODES)
          throw Error("Private grid enrollment limit reached");
        db.prepare("INSERT INTO nodes(id, token_hash, enrolled_at) VALUES(?,?,?)").run(id,digest(secret),clock());
        db.exec("COMMIT");
        // Return the secret once, directly to authorized local operator only.
        return {nodeId:id,token:id+"."+secret};
      }catch(e){try{db.exec("ROLLBACK");}catch{}throw e;}finally{db.close();}
    },
    heartbeat(token,report){
      requireEnabled(store,env);
      const {id,hash}=identify(token),r=validateReport(report),db=dbOpen(store,true);
      if(!db)throw Error("Node authorization denied");
      try{
        const entry=db.prepare("SELECT token_hash,revoked FROM nodes WHERE id=?").get(id);
        if(!entry||entry.revoked||!tokenMatches(entry.token_hash,hash))throw Error("Node authorization denied");
      }finally{db.close();}
      // Recheck authorization atomically with the update to handle revocation.
      const writer=dbOpen(store);
      try{
        const result=writer.prepare("UPDATE nodes SET heartbeat_at=?,report=? WHERE id=? AND token_hash=? AND revoked=0")
          .run(clock(),JSON.stringify(r),id,hash);
        if(result.changes!==1)throw Error("Node authorization denied");
      }finally{writer.close();}
      return {accepted:true,expiresInMs:HEARTBEAT_TTL_MS};
    },
    revoke(nodeId){
      if(!validEnvironment(store)||typeof nodeId!=="string"||!ID.test(nodeId))throw Error("Invalid revocation");
      const db=dbOpen(store,true);if(!db)return {revoked:false};db.close();
      const writer=dbOpen(store);
      try{
        const result=writer.prepare("UPDATE nodes SET revoked=1,token_hash='',heartbeat_at=NULL,report=NULL WHERE id=? AND revoked=0").run(nodeId);
        return {revoked:result.changes===1};
      }finally{writer.close();}
    },
    // Produce a placement suggestion, never assign/execute a workload.
    // A single GPU must meet the VRAM requirement. Never add GPU capacities.
    plan(request){
      requireEnabled(store,env);
      if(!hasExactKeys(request,["model","minFreeGpuMiB","minFreeRamMiB"])||
        typeof request.model!=="string"||!MODEL.test(request.model)||
        !capacity(request.minFreeGpuMiB,2097152)||!capacity(request.minFreeRamMiB,16777216))
        throw Error("Invalid placement requirements");
      const now=clock(),eligible=[];
      for(const row of rows(store)){
        if(!isRecent(now,row.heartbeat_at))continue;
        const r=validateReport(JSON.parse(row.report));
        const largest=Math.max(0,...r.gpus.map(g=>g.freeMiB));
        if(r.models.includes(request.model)&&largest>=request.minFreeGpuMiB&&r.ram.freeMiB>=request.minFreeRamMiB)
          eligible.push({nodeId:row.id,freeGpuMiB:largest,freeRamMiB:r.ram.freeMiB});
      }
      eligible.sort((a,b)=>b.freeGpuMiB-a.freeGpuMiB||b.freeRamMiB-a.freeRamMiB||a.nodeId.localeCompare(b.nodeId));
      return {status:eligible.length?"candidate":"unavailable",candidate:eligible[0]??null,
        eligibleNodes:eligible.length,execution:false,additionalProviderCostUSD:0,
        note:"Self-reported inventory, no weights attestation or execution authorization."};
    },
  });
}
