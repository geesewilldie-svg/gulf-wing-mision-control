// Weight partition B of the fixed CPU-only lab network.
const W=[[2,-1,1],[-1,3,2]],bias=[1,-1];
export function computeStageB(input){
  if(!Array.isArray(input)||input.length!==3||input.some(v=>!Number.isSafeInteger(v)||v<0||v>100))throw Error("Invalid stage B input");
  return W.map((row,i)=>row.reduce((sum,w,j)=>sum+w*input[j],bias[i]));
}
