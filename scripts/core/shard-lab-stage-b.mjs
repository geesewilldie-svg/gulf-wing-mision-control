// Fixed toy network, second weight partition. IPC only, one task, no network.
import { computeStageB } from "../../lib/core/toy-pipeline-stage-b.mjs";
process.once("message",message=>{
  const x=message?.activation;
  if(!Array.isArray(x)||x.length!==3||x.some(v=>!Number.isInteger(v)||v<0||v>100)){
    process.disconnect();return;
  }
  const output=computeStageB(x);
  process.send({output},()=>process.disconnect());
});
