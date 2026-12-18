import { Operations } from "../../lib/operations/store.mjs";
import { privateComputeManager } from "../../lib/core/trusted-compute.mjs";
import { createHeartbeatLab, discoverLocalCapacity, reportToLab } from "../../lib/core/trusted-compute-lab.mjs";
import { estimateGridCapacity } from "../../lib/core/grid-capacity-plan.mjs";

const [command,...args]=process.argv.slice(2);
const usage="Usage: npm run core:private-grid -- status | enroll --confirm-owner-consent | revoke NODE_ID | serve --confirm-local-test [PORT] | report --confirm-owner-consent PORT | plan MODEL MIN_FREE_GPU_MIB MIN_FREE_RAM_MIB | estimate deepseek-v4-pro|deepseek-v4-flash";
let store,lab;
try{
  if(!["test","staging"].includes(process.env.NEXUS_OPERATIONS_ENV))throw Error("Set NEXUS_OPERATIONS_ENV=test or staging explicitly");
  if(command==="report"&&args.length===2&&args[0]==="--confirm-owner-consent"){
    // Owner supplies a securely transferred credential via environment, not argv.
    if(process.env.NEXUS_TRUSTED_GRID_ENABLED!=="1")throw Error("Explicit grid opt-in required");
    const token=process.env.NEXUS_PRIVATE_NODE_TOKEN;
    if(!/^[0-9a-f-]{36}\.[0-9a-f]{64}$/.test(token??""))throw Error("Valid node credential required");
    const report=await discoverLocalCapacity();
    console.log(JSON.stringify(await reportToLab({token,port:Number(args[1]),confirmedOwnerConsent:true,report}),null,2));
  }else{
    store=new Operations();const manager=privateComputeManager(store);
    if(command==="status"&&args.length===0)console.log(JSON.stringify(manager.status(),null,2));
    else if(command==="estimate"&&args.length===1)console.log(JSON.stringify(estimateGridCapacity(args[0],manager.status()),null,2));
    else if(command==="enroll"&&args.length===1&&args[0]==="--confirm-owner-consent"){
      // Intentionally disclose the one-time credential only to this operator.
      console.log(JSON.stringify(manager.enroll({ownerConsent:true}),null,2));
    }else if(command==="revoke"&&args.length===1)console.log(JSON.stringify(manager.revoke(args[0]),null,2));
    else if(command==="plan"&&args.length===3)console.log(JSON.stringify(manager.plan({model:args[0],
      minFreeGpuMiB:Number(args[1]),minFreeRamMiB:Number(args[2])}),null,2));
    else if(command==="serve"&&args[0]==="--confirm-local-test"&&args.length<=2){
      if(!manager.status().enabled)throw Error("Private grid disabled or stopped");
      lab=createHeartbeatLab(manager);
      const port=await lab.listen(args.length===2?Number(args[1]):18791);
      console.log("Loopback-only heartbeat lab listening on 127.0.0.1:"+port);
      await new Promise(resolve=>{
        process.once("SIGINT",resolve);process.once("SIGTERM",resolve);
      });
    }else{console.error(usage);process.exitCode=1;}
  }
}catch(e){console.error(e.message);process.exitCode=1;}
finally{if(lab)await lab.close();store?.close();}
