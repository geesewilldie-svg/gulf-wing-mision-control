// Fixed toy network, second weight partition. IPC only, one task, no network.
const W=[[2,-1,1],[-1,3,2]],bias=[1,-1];
process.once("message",message=>{
  const x=message?.activation;
  if(!Array.isArray(x)||x.length!==3||x.some(v=>!Number.isInteger(v)||v<0||v>100)){
    process.disconnect();return;
  }
  const output=W.map((row,i)=>row.reduce((sum,w,j)=>sum+w*x[j],bias[i]));
  process.send({output},()=>process.disconnect());
});
