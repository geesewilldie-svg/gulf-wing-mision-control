// Fixed toy network, first weight partition. IPC only, one task, no network.
const W=[[1,2,1],[-1,1,2],[2,0,-1]],bias=[1,0,-2];
process.once("message",message=>{
  const x=message?.input;
  if(!Array.isArray(x)||x.length!==3||x.some(v=>!Number.isInteger(v)||Math.abs(v)>10)){
    process.disconnect();return;
  }
  const activation=W.map((row,i)=>Math.max(0,row.reduce((sum,w,j)=>sum+w*x[j],bias[i])));
  process.send({activation},()=>process.disconnect());
});
