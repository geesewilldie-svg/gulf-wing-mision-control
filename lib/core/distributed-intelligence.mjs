import { DatabaseSync } from "node:sqlite";
import { existsSync, lstatSync, chmodSync } from "node:fs";
import path from "node:path";

// A deliberately isolated Core capability: volunteer workers are untrusted.
// Never forward assistant prompts, conversation history, documents or secrets.
const BASE = "https://oai.aihorde.net/v1";
const FILE = "core-intelligence.sqlite";
export const DAILY_LIMIT = 3;
const FRESH_MS = 10 * 60 * 1000;
const CASES = Object.freeze({
  aperture: Object.freeze({model:"koboldcpp/Apertus-v1.5-8B",prompt:"Return only the integer result of 17 multiplied by 19.",expected:"323",tokens:32}),
  qwen: Object.freeze({model:"Qwen/Qwen3.8-Flash-Next",prompt:"Return only the integer result of 23 multiplied by 17.",expected:"391",tokens:64}),
});
const MODELS = Object.values(CASES).map(c=>c.model);
const day = at=>new Date(at).toISOString().slice(0,10);
const allowedEnvironment = s=>["test","staging"].includes(s.environment);
const enabled = (s,env)=>allowedEnvironment(s)&&env.NEXUS_HORDE_ENABLED==="1"&&!s.globalStop();
const integer = x=>Number.isSafeInteger(x)&&x>=0?x:null;
const number = x=>typeof x==="number"&&Number.isFinite(x)&&x>=0?x:null;
function dbPath(store){return path.join(store.root,FILE);}
function open(store,readonly=false){
  const target=dbPath(store);
  if(existsSync(target)){
    const stat=lstatSync(target);
    if(!stat.isFile()||stat.isSymbolicLink())throw Error("Unsafe grid state file");
  }else if(readonly)return null;
  const db=new DatabaseSync(target,{readOnly:readonly});
  try {
    db.exec("PRAGMA busy_timeout=5000;");
    if(!readonly){
      if(process.platform!=="win32")chmodSync(target,0o600);
      db.exec("CREATE TABLE IF NOT EXISTS attempts (id INTEGER PRIMARY KEY, day TEXT NOT NULL, at INTEGER NOT NULL, model TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('pending','pass','incorrect','failed')), elapsed INTEGER, queue REAL, kudos REAL);");
    }
    return db;
  }catch(e){db.close();throw e;}
}
function authorize(store,env,request,command){
  if(!enabled(store,env))throw Error("AI Horde disabled, stopped, or not in test/staging");
  if(!request||typeof request!=="object"||Array.isArray(request))throw Error("Explicit public authorization required");
  const fields=command==="smoke"?["confirmedPublic","purpose","audience","test"]:["confirmedPublic","purpose","audience"];
  if(Object.keys(request).sort().join("|")!==fields.sort().join("|")||
     request.confirmedPublic!==true||request.purpose!=="synthetic-test"||request.audience!=="adult")
    throw Error("Only explicitly confirmed adult synthetic tests are accepted");
  if(command==="smoke"&&!Object.hasOwn(CASES,request.test))throw Error("Choose an allowlisted synthetic test");
}
async function json(transport,endpoint,init,timeout){
  const res=await transport(BASE+endpoint,{
    ...init,redirect:"error",signal:AbortSignal.timeout(timeout),
    headers:{accept:"application/json",...(init.headers??{})},
  });
  if(!res.ok)throw Error("Provider HTTP "+res.status);
  const reader=res.body?.getReader();
  if(!reader)throw Error("Missing response body");
  const chunks=[];let size=0;
  try{
    for(;;){
      const r=await reader.read();if(r.done)break;
      size+=r.value.byteLength;
      if(size>1_000_000){await reader.cancel();throw Error("Provider response too large");}
      chunks.push(r.value);
    }
  }finally{reader.releaseLock();}
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
async function catalog(transport){
  let result;
  try {result=await json(transport,"/models",{},30000);}
  catch {throw Error("Anonymous provider catalog request failed; no retry or paid fallback");}
  if(!Array.isArray(result?.data))throw Error("Invalid provider catalog");
  // No unknown names, worker IDs, arbitrary upstream metadata or model claims.
  return MODELS.map(model=>{
    const r=result.data.find(x=>x?.id===model);
    return {model,workers:integer(r?.x_horde?.workers),queued:integer(r?.x_horde?.queued)};
  });
}
function reserve(store,at,model){
  const db=open(store);
  try{
    db.exec("BEGIN IMMEDIATE");
    const date=day(at);
    const count=db.prepare("SELECT count(*) AS n FROM attempts WHERE day=?").get(date).n;
    if(count>=DAILY_LIMIT)throw Error("Daily anonymous generation limit reached");
    if(db.prepare("SELECT 1 FROM attempts WHERE day=? AND state='pending'").get(date))
      throw Error("A generation is pending; no concurrent generation or automatic retry");
    const id=db.prepare("INSERT INTO attempts(day,at,model,state) VALUES(?,?,?,'pending')").run(date,at,model).lastInsertRowid;
    db.exec("COMMIT");return id;
  }catch(e){try{db.exec("ROLLBACK");}catch{}throw e;}
  finally{db.close();}
}
function finish(store,id,state,elapsed=null,queue=null,kudos=null){
  const db=open(store);
  try {db.prepare("UPDATE attempts SET state=?,elapsed=?,queue=?,kudos=? WHERE id=? AND state='pending'").run(state,elapsed,queue,kudos,id);}
  finally{db.close();}
}
export function gridStatus(store,at=Date.now(),env=process.env){
  const status={version:1,enabled:enabled(store,env),mode:"adult-synthetic-only",provider:"AI Horde",additionalCostUSD:0,
    dailyLimit:DAILY_LIMIT,attemptsToday:0,last:null,verifiedRecently:false,stateAvailable:true};
  let db;
  try{
    db=open(store,true);if(!db)return status;
    status.attemptsToday=db.prepare("SELECT count(*) AS n FROM attempts WHERE day=?").get(day(at)).n;
    const row=db.prepare("SELECT at,model,state,elapsed,queue,kudos FROM attempts ORDER BY id DESC LIMIT 1").get();
    if(row&&MODELS.includes(row.model)&&["pending","pass","incorrect","failed"].includes(row.state)){
      status.last={at:new Date(row.at).toISOString(),model:row.model,state:row.state,elapsedMs:integer(row.elapsed),queueWaitSeconds:number(row.queue),kudos:number(row.kudos)};
      status.verifiedRecently=row.state==="pass"&&at>=row.at&&at-row.at<FRESH_MS;
    }
  }catch{status.stateAvailable=false;status.enabled=false;status.verifiedRecently=false;}
  finally{db?.close();}
  return status;
}
export function intelligenceManager(store,{transport=fetch,env=process.env,clock=Date.now}={}){
  return Object.freeze({
    status:()=>gridStatus(store,clock(),env),
    async discover(request){
      authorize(store,env,request,"catalog");
      return {provider:"AI Horde",additionalCostUSD:0,models:await catalog(transport)};
    },
    async smoke(request){
      authorize(store,env,request,"smoke");
      const c=CASES[request.test], models=await catalog(transport);
      if(!models.some(m=>m.model===c.model&&m.workers>0))
        return {status:"unavailable",model:c.model,additionalCostUSD:0};
      // Recheck authorization after catalog await and before budget reservation.
      authorize(store,env,request,"smoke");
      const start=clock(),id=reserve(store,start,c.model);
      try{
        authorize(store,env,request,"smoke");
        const result=await json(transport,"/chat/completions",{
          method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({model:c.model,messages:[{role:"user",content:c.prompt}],
            max_tokens:c.tokens,temperature:0,stream:false,horde:{include_reasoning:false}}),
        },90000);
        if(result.model!==c.model)throw Error("Model label mismatch");
        const response=result.choices?.[0]?.message?.content;
        const state=typeof response==="string"&&response.trim()===c.expected&&result.choices?.[0]?.finish_reason==="stop"?"pass":"incorrect";
        const elapsed=Math.max(0,clock()-start),queue=number(result.x_horde?.queue_wait_seconds),kudos=number(result.x_horde?.kudos);
        finish(store,id,state,elapsed,queue,kudos);
        return {status:state,model:c.model,elapsedMs:elapsed,queueWaitSeconds:queue,kudos,additionalCostUSD:0,
          note:"Worker-reported model label is not attestation; no private workloads."};
      }catch{
        finish(store,id,"failed");
        // Do not surface arbitrary provider content or transport details.
        throw Error("Anonymous generation failed; attempt counted, no retry or paid fallback");
      }
    },
  });
}
