// Fixed toy network, first weight partition. IPC only, one task, no network.
import { computeStageA } from "../../lib/core/toy-pipeline-stage-a.mjs";
process.once("message",message=>{
  const x=message?.input;
  if(!Array.isArray(x)||x.length!==3||x.some(v=>!Number.isInteger(v)||Math.abs(v)>10)){
    process.disconnect();return;
  }
  const activation=computeStageA(x);
  process.send({activation},()=>process.disconnect());
});
