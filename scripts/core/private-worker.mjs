import { readFileSync,lstatSync } from "node:fs";
import { Operations } from "../../lib/operations/store.mjs";
import { privateComputeManager } from "../../lib/core/trusted-compute.mjs";
import { createPrivateWorkerServer,createPrivateWorkerClient,runPrivateWorkerOnce,runToyPipelineWorkerOnce } from "../../lib/core/private-worker-transport.mjs";
import { inspectCoordinatorReadiness } from "../../lib/core/private-worker-readiness.mjs";

const [command,...args]=process.argv.slice(2);
const usage="Usage: npm run core:private-worker -- preflight HOST --confirm-local-check | serve HOST PORT --confirm-encrypted-lab [--confirm-private-bind] | queue MODEL MIN_GPU_MIB MIN_RAM_MIB --confirm-synthetic | once HOST PORT MODEL --confirm-owner-consent | pipeline-queue --confirm-toy-pipeline | pipeline-once HOST PORT A|B --confirm-owner-consent";
function readPrivateFile(file){
  const s=lstatSync(file);
  if(!s.isFile()||s.isSymbolicLink()||s.size>65536)throw Error("Invalid local certificate/key file");
  return readFileSync(file);
}
let store,server;
try{
  if(!["test","staging"].includes(process.env.NEXUS_OPERATIONS_ENV)||
    process.env.NEXUS_TRUSTED_GRID_ENABLED!=="1"||process.env.NEXUS_PRIVATE_JOBS_ENABLED!=="1")throw Error("Explicit test/staging private grid + synthetic jobs opt-in required");
  if((command==="once"||command==="pipeline-once")&&args.length===4&&args[3]==="--confirm-owner-consent"){
    const client=createPrivateWorkerClient({host:args[0],port:Number(args[1]),cert:readFileSync(process.env.NEXUS_GRID_CERT_FILE,"utf8"),
      token:process.env.NEXUS_PRIVATE_NODE_TOKEN,confirmedOwnerConsent:true});
    if(command==="pipeline-once"){
      if(process.env.NEXUS_PRIVATE_PIPELINE_ENABLED!=="1")throw Error("Separate toy pipeline opt-in required");
      console.log(JSON.stringify(await runToyPipelineWorkerOnce({client,approvedStage:args[2],confirmedOwnerConsent:true}),null,2));
    }else console.log(JSON.stringify(await runPrivateWorkerOnce({client,approvedModel:args[2],confirmedOwnerConsent:true}),null,2));
  }else{
    store=new Operations();const manager=privateComputeManager(store);
    if(command==="preflight"&&args.length===2&&args[1]==="--confirm-local-check"){
      console.log(JSON.stringify(inspectCoordinatorReadiness({host:args[0],cert:readPrivateFile(process.env.NEXUS_GRID_CERT_FILE),
        key:readPrivateFile(process.env.NEXUS_GRID_KEY_FILE),status:manager.status(),confirmedLocalCheck:true}),null,2));
    }else if(command==="queue"&&args.length===4&&args[3]==="--confirm-synthetic"){
      console.log(JSON.stringify(manager.queueSynthetic({confirmedSynthetic:true,model:args[0],minFreeGpuMiB:Number(args[1]),minFreeRamMiB:Number(args[2])}),null,2));
    }else if(command==="pipeline-queue"&&args.length===1&&args[0]==="--confirm-toy-pipeline"){
      console.log(JSON.stringify(manager.queueToyPipeline({confirmedToyPipeline:true}),null,2));
    }else if(command==="serve"&&(args.length===3||args.length===4)&&args[2]==="--confirm-encrypted-lab"&&
      (args.length===3||args[3]==="--confirm-private-bind")){
      if(!manager.status().syntheticJobsEnabled)throw Error("Private jobs disabled or stopped");
      const cert=readPrivateFile(process.env.NEXUS_GRID_CERT_FILE),key=readPrivateFile(process.env.NEXUS_GRID_KEY_FILE);
      if(!inspectCoordinatorReadiness({host:args[0],cert,key,status:manager.status(),confirmedLocalCheck:true}).readyForExplicitBind)
        throw Error("Coordinator preflight failed");
      server=createPrivateWorkerServer(manager,{cert,key});
      const port=await server.listen({host:args[0],port:Number(args[1]),confirmedPrivateBind:args[3]==="--confirm-private-bind"});
      console.log("Encrypted synthetic worker listener started on explicit interface, port "+port);
      await new Promise(resolve=>{process.once("SIGINT",resolve);process.once("SIGTERM",resolve);});
    }else{console.error(usage);process.exitCode=1;}
  }
}catch{console.error("Private worker command rejected; verify opt-in, certificate, address, credentials and arguments. No automatic retry.");process.exitCode=1;}
finally{if(server)await server.close();store?.close();}
