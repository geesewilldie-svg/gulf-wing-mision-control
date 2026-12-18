import { fork } from "node:child_process";
import { fileURLToPath,pathToFileURL } from "node:url";

function runStage(file,payload,key,length){
  return new Promise((resolve,reject)=>{
    const child=fork(fileURLToPath(new URL(file,import.meta.url)),[],{
      execArgv:[],stdio:["ignore","ignore","ignore","ipc"],windowsHide:true,
    });
    let response=null,done=false;
    const finish=(err,value)=>{
      if(done)return;done=true;clearTimeout(timer);if(err)reject(err);else resolve(value);
    };
    const timer=setTimeout(()=>{child.kill();finish(Error("Toy shard timed out"));},5000);
    child.once("message",value=>{
      const v=value?.[key];
      if(Array.isArray(v)&&v.length===length&&v.every(n=>Number.isSafeInteger(n)&&Math.abs(n)<=1000))response=v;
      else{child.kill();finish(Error("Invalid toy activation"));}
    });
    child.once("error",()=>finish(Error("Toy shard failed")));
    child.once("exit",code=>{
      if(code!==0||!response)finish(Error("Toy shard did not return a result"));
      else finish(null,{values:response,pid:child.pid});
    });
    child.send(payload,err=>{if(err){child.kill();finish(Error("Toy shard IPC failed"));}});
  });
}
// Sequential weight partitions in separate processes, not independent jobs.
// This tiny proof runs on CPU and has no integration into the remote worker.
export async function runFixedShardLab({confirmedLocalTest}={}){
  if(confirmedLocalTest!==true)throw Error("Explicit local toy test confirmation required");
  const a=await runStage("./shard-lab-stage-a.mjs",{input:[2,-1,3]},"activation",3);
  const b=await runStage("./shard-lab-stage-b.mjs",{activation:a.values},"output",2);
  return {kind:"local-cpu-toy-partition",activation:a.values,output:b.values,
    distinctProcesses:a.pid!==b.pid,expected:[6,4],passed:b.values[0]===6&&b.values[1]===4,
    actualLlm:false,physicalHosts:1,additionalProviderCostUSD:0};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{if(process.argv.length!==3||process.argv[2]!=="--confirm-local-test")throw Error("Confirm local test");
    console.log(JSON.stringify(await runFixedShardLab({confirmedLocalTest:true}),null,2));}
  catch{console.error("Local toy shard test failed or not confirmed");process.exitCode=1;}
}
