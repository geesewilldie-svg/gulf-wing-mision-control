// Weight partition A of the fixed CPU-only lab network.
const W=[[1,2,1],[-1,1,2],[2,0,-1]],bias=[1,0,-2];
export function computeStageA(input){
  if(!Array.isArray(input)||input.length!==3||input.some(v=>!Number.isSafeInteger(v)||Math.abs(v)>10))throw Error("Invalid stage A input");
  return W.map((row,i)=>Math.max(0,row.reduce((sum,w,j)=>sum+w*input[j],bias[i])));
}
