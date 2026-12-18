import { DatabaseSync } from "node:sqlite";
import { existsSync, lstatSync, chmodSync } from "node:fs";
import { randomBytes, randomUUID, createHash, timingSafeEqual } from "node:crypto";
import path from "node:path";
import {PRIVATE_CASE,PRIVATE_LEASE_MS,TOY_PIPELINE_CASE,TOY_PIPELINE_LEASE_MS,TOY_PIPELINE_RAM_FLOOR} from "./private-grid-protocol.mjs";
export {PRIVATE_CASE,PRIVATE_LEASE_MS,TOY_PIPELINE_CASE,TOY_PIPELINE_LEASE_MS,TOY_PIPELINE_RAM_FLOOR} from "./private-grid-protocol.mjs";

// Owner-authorized inventory and bounded synthetic dispatch. No arbitrary
// prompts, model installations, public listener or memory pooling.
const FILE = "core-private-compute.sqlite";
export const HEARTBEAT_TTL_MS = 120000;
const MAX_NODES = 32;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOKEN = /^([0-9a-f-]{36})\.([0-9a-f]{64})$/;
const MODEL = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,119}$/;
const TOY_PIPELINE_TTL_MS=120000;
const TOY_INPUT=[2,-1,3],TOY_ACTIVATION=[4,3,0],TOY_OUTPUT=[6,4];
const QUEUE_TTL_MS=120000,MAX_DAILY_JOBS=3;
const utcDay=at=>new Date(at).toISOString().slice(0,10);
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
      db.exec("CREATE TABLE IF NOT EXISTS synthetic_jobs (id TEXT PRIMARY KEY, day TEXT NOT NULL, created_at INTEGER NOT NULL, model TEXT NOT NULL, min_gpu INTEGER NOT NULL, min_ram INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN ('queued','leased','pass','fail','refused','expired','revoked')), node_id TEXT, lease_until INTEGER);");
      db.exec("CREATE TABLE IF NOT EXISTS toy_pipelines (id TEXT PRIMARY KEY,day TEXT NOT NULL,created_at INTEGER NOT NULL,state TEXT NOT NULL CHECK(state IN ('a-ready','a-leased','b-ready','b-leased','pass','fail','refused','expired','revoked')),node_a TEXT,node_b TEXT,lease_until INTEGER,activation TEXT);");
    }
    return db;
  }catch(e){db.close();throw e;}
}
function requireEnabled(store,env){
  if(!enabled(store,env))throw Error("Private grid disabled, stopped, or not in test/staging");
}
const jobsEnabled=(store,env)=>enabled(store,env)&&env.NEXUS_PRIVATE_JOBS_ENABLED==="1";
const pipelinesEnabled=(store,env)=>jobsEnabled(store,env)&&env.NEXUS_PRIVATE_PIPELINE_ENABLED==="1";
function requirePipelines(store,env){
  if(!pipelinesEnabled(store,env))throw Error("Private toy pipeline disabled or stopped");
}
function requireJobs(store,env){
  if(!jobsEnabled(store,env))throw Error("Private synthetic jobs disabled or stopped");
}
function expireJobs(db,now){
  db.prepare("UPDATE synthetic_jobs SET state='expired' WHERE (state='queued' AND created_at+?<=?) OR (state='leased' AND lease_until<=?)").run(QUEUE_TTL_MS,now,now);
}
function expirePipelines(db,now){
  db.prepare("UPDATE toy_pipelines SET state='expired',activation=NULL WHERE state IN ('a-ready','a-leased','b-ready','b-leased') AND (created_at+?<=? OR (state IN ('a-leased','b-leased') AND lease_until<=?))").run(TOY_PIPELINE_TTL_MS,now,now);
}
function nodeBusy(db,id){
  return !!db.prepare("SELECT 1 FROM synthetic_jobs WHERE node_id=? AND state='leased'").get(id)||
    !!db.prepare("SELECT 1 FROM toy_pipelines WHERE (node_a=? AND state='a-leased') OR (node_b=? AND state='b-leased')").get(id,id);
}
const validVector=(values,size)=>Array.isArray(values)&&values.length===size&&values.every(v=>Number.isSafeInteger(v)&&Math.abs(v)<=1000);
const equalsVector=(a,b)=>validVector(a,b.length)&&a.every((v,i)=>v===b[i]);
function transaction(db,fn){
  db.exec("BEGIN IMMEDIATE");
  try{const result=fn();db.exec("COMMIT");return result;}
  catch(e){try{db.exec("ROLLBACK");}catch{}throw e;}
}
function authorizedNode(db,token){
  const {id,hash}=identify(token),n=db.prepare("SELECT id, token_hash, revoked, heartbeat_at, report FROM nodes WHERE id=?").get(id);
  if(!n||n.revoked||!tokenMatches(n.token_hash,hash))throw Error("Node authorization denied");
  return n;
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
    largestFreeGpuMiB:0,additionalProviderCostUSD:0,stateAvailable:true,
    reportedGpuCount:0,totalReportedFreeGpuMiB:0,gpuReportingNodes:0,
    syntheticJobsEnabled:jobsEnabled(store,env),jobs:{queued:0,leased:0,passed:0},
    pipelineLabEnabled:pipelinesEnabled(store,env),pipelines:{ready:0,leased:0,passed:0}};
  try{
    const records=rows(store);state.enrolled=records.length;
    for(const row of records){
      if(!isRecent(at,row.heartbeat_at))continue;
      const r=validateReport(JSON.parse(row.report));
      state.recent++;if(r.models.length)state.modelReporting++;
      if(r.gpus.length)state.gpuReportingNodes++;
      for(const g of r.gpus){
        state.largestFreeGpuMiB=Math.max(state.largestFreeGpuMiB,g.freeMiB);
        state.reportedGpuCount++;state.totalReportedFreeGpuMiB+=g.freeMiB;
      }
    }
    const db=dbOpen(store,true);
    if(db)try{
      if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='synthetic_jobs'").get()){
        state.jobs.queued=db.prepare("SELECT count(*) AS n FROM synthetic_jobs WHERE state='queued' AND created_at+?>?").get(QUEUE_TTL_MS,at).n;
        state.jobs.leased=db.prepare("SELECT count(*) AS n FROM synthetic_jobs j JOIN nodes n ON n.id=j.node_id WHERE j.state='leased' AND j.lease_until>? AND n.revoked=0").get(at).n;
        state.jobs.passed=db.prepare("SELECT count(*) AS n FROM synthetic_jobs WHERE state='pass'").get().n;
      }
      if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='toy_pipelines'").get()){
        state.pipelines.ready=db.prepare("SELECT count(*) AS n FROM toy_pipelines WHERE state IN ('a-ready','b-ready') AND created_at+?>?").get(TOY_PIPELINE_TTL_MS,at).n;
        state.pipelines.leased=db.prepare("SELECT count(*) AS n FROM toy_pipelines WHERE state IN ('a-leased','b-leased') AND created_at+?>? AND lease_until>?").get(TOY_PIPELINE_TTL_MS,at,at).n;
        state.pipelines.passed=db.prepare("SELECT count(*) AS n FROM toy_pipelines WHERE state='pass'").get().n;
      }
    }finally{db.close();}
  }catch{state.enabled=false;state.syntheticJobsEnabled=false;state.pipelineLabEnabled=false;state.stateAvailable=false;state.recent=0;state.modelReporting=0;state.largestFreeGpuMiB=0;state.reportedGpuCount=0;state.totalReportedFreeGpuMiB=0;state.gpuReportingNodes=0;}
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
      try{return transaction(writer,()=>{
        const result=writer.prepare("UPDATE nodes SET revoked=1,token_hash='',heartbeat_at=NULL,report=NULL WHERE id=? AND revoked=0").run(nodeId);
        writer.prepare("UPDATE synthetic_jobs SET state='revoked' WHERE node_id=? AND state='leased'").run(nodeId);
        writer.prepare("UPDATE toy_pipelines SET state='revoked',activation=NULL WHERE (node_a=? OR node_b=?) AND state IN ('a-ready','a-leased','b-ready','b-leased')").run(nodeId,nodeId);
        return {revoked:result.changes===1};
      });}finally{writer.close();}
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
    queueSynthetic(request){
      requireJobs(store,env);
      if(!hasExactKeys(request,["confirmedSynthetic","model","minFreeGpuMiB","minFreeRamMiB"])||
        request.confirmedSynthetic!==true||typeof request.model!=="string"||!MODEL.test(request.model)||
        !capacity(request.minFreeGpuMiB,2097152)||!capacity(request.minFreeRamMiB,16777216)||request.minFreeRamMiB<2048)
        throw Error("Explicit fixed synthetic task and minimum 2048 MiB free RAM required");
      const db=dbOpen(store),now=clock(),id=randomUUID();
      try{return transaction(db,()=>{
        expireJobs(db,now);
        if(db.prepare("SELECT count(*) AS n FROM synthetic_jobs WHERE day=?").get(utcDay(now)).n>=MAX_DAILY_JOBS)
          throw Error("Daily private synthetic job limit reached");
        db.prepare("INSERT INTO synthetic_jobs(id,day,created_at,model,min_gpu,min_ram,state) VALUES(?,?,?,?,?,?,'queued')")
          .run(id,utcDay(now),now,request.model,request.minFreeGpuMiB,request.minFreeRamMiB);
        return {jobId:id,caseId:PRIVATE_CASE,state:"queued",additionalProviderCostUSD:0};
      });}finally{db.close();}
    },
    claimSynthetic(token,request){
      requireJobs(store,env);
      if(!hasExactKeys(request,["approvedModel"])||typeof request.approvedModel!=="string"||!MODEL.test(request.approvedModel))
        throw Error("Explicit owner-approved model required");
      const db=dbOpen(store),now=clock();
      try{return transaction(db,()=>{
        const n=authorizedNode(db,token);
        expireJobs(db,now);
        expirePipelines(db,now);
        if(!isRecent(now,n.heartbeat_at))return {job:null};
        if(nodeBusy(db,n.id))return {job:null};
        const r=validateReport(JSON.parse(n.report)),largest=Math.max(0,...r.gpus.map(g=>g.freeMiB));
        if(!r.models.includes(request.approvedModel))return {job:null};
        const j=db.prepare("SELECT * FROM synthetic_jobs WHERE state='queued' AND model=? AND min_gpu<=? AND min_ram<=? ORDER BY created_at,id LIMIT 1")
          .get(request.approvedModel,largest,r.ram.freeMiB);
        if(!j)return {job:null};
        const leaseUntil=now+PRIVATE_LEASE_MS;
        db.prepare("UPDATE synthetic_jobs SET state='leased',node_id=?,lease_until=? WHERE id=? AND state='queued'").run(n.id,leaseUntil,j.id);
        return {job:{jobId:j.id,caseId:PRIVATE_CASE,model:j.model,minFreeGpuMiB:j.min_gpu,minFreeRamMiB:j.min_ram,leaseMs:PRIVATE_LEASE_MS}};
      });}finally{db.close();}
    },
    finishSynthetic(token,request){
      requireJobs(store,env);
      if(!hasExactKeys(request,["jobId","outcome"])||typeof request.jobId!=="string"||!ID.test(request.jobId)||
        !["pass","fail","refused"].includes(request.outcome))throw Error("Invalid synthetic outcome");
      const db=dbOpen(store),now=clock();
      try{return transaction(db,()=>{
        const n=authorizedNode(db,token);
        expireJobs(db,now);
        const u=db.prepare("UPDATE synthetic_jobs SET state=? WHERE id=? AND node_id=? AND state='leased' AND lease_until>?")
          .run(request.outcome,request.jobId,n.id,now);
        if(u.changes!==1)throw Error("Invalid or expired lease");
        return {accepted:true,outcome:request.outcome};
      });}finally{db.close();}
    },
    // Fixed two-layer CPU proof only: one daily run, two separate enrolled
    // credentials, no arbitrary tensors, prompts, code, models or GPU use.
    queueToyPipeline(request){
      requirePipelines(store,env);
      if(!hasExactKeys(request,["confirmedToyPipeline"])||request.confirmedToyPipeline!==true)
        throw Error("Explicit fixed toy pipeline confirmation required");
      const db=dbOpen(store),now=clock(),id=randomUUID();
      try{return transaction(db,()=>{
        expirePipelines(db,now);
        if(db.prepare("SELECT 1 FROM toy_pipelines WHERE day=?").get(utcDay(now)))throw Error("Daily toy pipeline limit reached");
        db.prepare("INSERT INTO toy_pipelines(id,day,created_at,state) VALUES(?,?,?,'a-ready')").run(id,utcDay(now),now);
        return {pipelineId:id,caseId:TOY_PIPELINE_CASE,state:"a-ready",additionalProviderCostUSD:0};
      });}finally{db.close();}
    },
    claimToyStage(token,request){
      requirePipelines(store,env);
      if(!hasExactKeys(request,["approvedStage"])||!["A","B"].includes(request.approvedStage))throw Error("Explicit owner-approved toy stage required");
      const db=dbOpen(store),now=clock(),stage=request.approvedStage;
      try{return transaction(db,()=>{
        const n=authorizedNode(db,token);
        expireJobs(db,now);expirePipelines(db,now);
        if(!isRecent(now,n.heartbeat_at)||nodeBusy(db,n.id))return {job:null};
        const report=validateReport(JSON.parse(n.report));
        if(report.ram.freeMiB<TOY_PIPELINE_RAM_FLOOR)return {job:null};
        const j=stage==="A"?db.prepare("SELECT * FROM toy_pipelines WHERE state='a-ready' ORDER BY created_at,id LIMIT 1").get():
          db.prepare("SELECT p.* FROM toy_pipelines p JOIN nodes a ON p.node_a=a.id WHERE p.state='b-ready' AND p.node_a<>? AND a.revoked=0 ORDER BY p.created_at,p.id LIMIT 1").get(n.id);
        if(!j)return {job:null};
        const input=stage==="A"?TOY_INPUT:JSON.parse(j.activation);
        if(!equalsVector(input,stage==="A"?TOY_INPUT:TOY_ACTIVATION)){
          db.prepare("UPDATE toy_pipelines SET state='fail',activation=NULL WHERE id=?").run(j.id);
          return {job:null};
        }
        const until=Math.min(now+TOY_PIPELINE_LEASE_MS,j.created_at+TOY_PIPELINE_TTL_MS);
        if(stage==="A")db.prepare("UPDATE toy_pipelines SET state='a-leased',node_a=?,lease_until=? WHERE id=?").run(n.id,until,j.id);
        else db.prepare("UPDATE toy_pipelines SET state='b-leased',node_b=?,lease_until=? WHERE id=?").run(n.id,until,j.id);
        return {job:{pipelineId:j.id,caseId:TOY_PIPELINE_CASE,stage,input,minFreeRamMiB:TOY_PIPELINE_RAM_FLOOR,leaseMs:until-now}};
      });}finally{db.close();}
    },
    finishToyStage(token,request){
      requirePipelines(store,env);
      if(!hasExactKeys(request,["pipelineId","stage","outcome","values"])||typeof request.pipelineId!=="string"||!ID.test(request.pipelineId)||
        !["A","B"].includes(request.stage)||!["completed","refused"].includes(request.outcome)||
        (request.outcome==="refused"?request.values!==null:!validVector(request.values,request.stage==="A"?3:2)))
        throw Error("Invalid fixed toy stage result");
      const db=dbOpen(store),now=clock();
      try{return transaction(db,()=>{
        const n=authorizedNode(db,token);expirePipelines(db,now);
        const j=db.prepare("SELECT * FROM toy_pipelines WHERE id=?").get(request.pipelineId);
        const a=request.stage==="A",expectedState=a?"a-leased":"b-leased";
        if(!j||j.state!==expectedState||(a?j.node_a:j.node_b)!==n.id||j.lease_until<=now)throw Error("Invalid or expired toy stage lease");
        let state=request.outcome==="refused"?"refused":equalsVector(request.values,a?TOY_ACTIVATION:TOY_OUTPUT)?(a?"b-ready":"pass"):"fail";
        db.prepare("UPDATE toy_pipelines SET state=?,activation=?,lease_until=NULL WHERE id=?")
          .run(state,state==="b-ready"?JSON.stringify(request.values):null,j.id);
        return {accepted:true,state};
      });}finally{db.close();}
    },
  });
}
